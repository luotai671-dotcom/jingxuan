import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createPreviewServer, loadDefaultRedirects } from '../server/preview-server.mjs';
import { onRequestGet, onRequestHead } from '../functions/go/[id].js';
import { REDIRECT_MAP } from '../functions/go/_redirects-map.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const SERVICES_PATH = path.join(ROOT_DIR, 'src', 'data', 'services.json');
const OFFLINE_MAP_PATH = path.join(ROOT_DIR, 'server', 'offline-go-map.js');

const EDGE_CANDIDATES = [
  process.env.BROWSER_BIN,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
].filter(Boolean);

async function findBrowserBinary() {
  for (const p of EDGE_CANDIDATES) {
    try {
      await fs.access(p);
      return p;
    } catch {
      // continue
    }
  }
  throw new Error('No Chromium/Edge binary found');
}

async function listHtmlFiles(dir) {
  const results = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await listHtmlFiles(full)));
    } else if (entry.name.endsWith('.html')) {
      results.push(full);
    }
  }
  return results;
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (e) => reject(new Error(`WebSocket error: ${e.message || 'failed'}`)), {
        once: true
      });
    });
    this.ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      } else if (msg.method) {
        const handlers = this.listeners.get(msg.method) || [];
        for (const fn of handlers) fn(msg);
      }
    });
  }

  async send(method, params = {}, sessionId = undefined) {
    await this.ready;
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, 15000);
      this.pending.set(id, {
        resolve: (res) => {
          clearTimeout(timer);
          resolve(res);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        }
      });
      this.ws.send(JSON.stringify(payload));
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  waitForEvent(method, sessionId = undefined, timeoutMs = 10000, predicate = null) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`Timeout waiting for ${method}`));
      }, timeoutMs);
      const handler = (msg) => {
        if (sessionId && msg.sessionId !== sessionId) return;
        if (predicate && !predicate(msg.params)) return;
        cleanup();
        resolve(msg.params);
      };
      const cleanup = () => {
        clearTimeout(timer);
        const list = this.listeners.get(method) || [];
        const idx = list.indexOf(handler);
        if (idx !== -1) list.splice(idx, 1);
      };
      this.on(method, handler);
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function launchBrowser(browserBin, userDataDir) {
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    'about:blank'
  ];
  const proc = spawn(browserBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for DevTools URL. Output:\n${buf}`));
    }, 15000);
    const onChunk = (chunk) => {
      buf += chunk.toString('utf8');
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    };
    proc.stderr.on('data', onChunk);
    proc.stdout.on('data', onChunk);
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Browser exited early (${code}). Output:\n${buf}`));
    });
  });
  return { proc, wsUrl };
}

async function evalJs(cdp, sessionId, expression) {
  const res = await cdp.send(
    'Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true },
    sessionId
  );
  if (res.exceptionDetails) {
    throw new Error(`Page eval error: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`);
  }
  return res.result?.value;
}

async function navigateAndSettle(cdp, sessionId, url) {
  const loaded = cdp.waitForEvent('Page.loadEventFired', sessionId, 15000);
  await cdp.send('Page.navigate', { url }, sessionId);
  await loaded;
  await new Promise((r) => setTimeout(r, 100));
}

function extractInviteCode(url) {
  const m = String(url || '').match(/code=([A-Za-z0-9]+)/);
  return m ? m[1] : '';
}

async function run() {
  const errors = [];
  const services = JSON.parse(await fs.readFile(SERVICES_PATH, 'utf8'));
  const serviceMap = new Map(services.map((s) => [s.id, s]));

  // 1. Unified Redirect Mapping Consistency (services.json == _redirects-map.js == offline-go-map.js == preview-server.mjs)
  const offlineRaw = await fs.readFile(OFFLINE_MAP_PATH, 'utf8');
  const offlineMatch = offlineRaw.match(/__JX_OFFLINE_GO_MAP__\s*=\s*(\{[\s\S]*?\});/);
  if (!offlineMatch) {
    throw new Error('Failed to parse __JX_OFFLINE_GO_MAP__ from server/offline-go-map.js');
  }
  const offlineMap = JSON.parse(offlineMatch[1]);
  const previewMap = loadDefaultRedirects();

  if (
    services.length !== 23 ||
    Object.keys(REDIRECT_MAP).length !== 23 ||
    Object.keys(offlineMap).length !== 23 ||
    Object.keys(previewMap).length !== 23
  ) {
    errors.push(
      `Unified redirect map count mismatch: services=${services.length}, functions=${Object.keys(REDIRECT_MAP).length}, offline=${Object.keys(offlineMap).length}, preview=${Object.keys(previewMap).length}`
    );
  }

  for (const svc of services) {
    const code = extractInviteCode(svc.url);
    if (!code) {
      errors.push(`Brand ${svc.id} missing invite code in services.json`);
    }
    if (REDIRECT_MAP[svc.id]?.target !== svc.url) {
      errors.push(`functions/go/_redirects-map.js mismatch for ${svc.id}`);
    }
    if (offlineMap[svc.id] !== svc.url) {
      errors.push(`server/offline-go-map.js mismatch for ${svc.id}`);
    }
    if (previewMap[svc.id]?.target !== svc.url) {
      errors.push(`server/preview-server.mjs map mismatch for ${svc.id}`);
    }
  }

  // 2. Full-Site Static Link & Script Audit (Areas 1-10 across 87 HTML files + JS files)
  const htmlFiles = await listHtmlFiles(DIST_DIR);
  let totalGoLinks = 0;
  let totalBrandLinks = 0;
  const pagesWithGo = new Set();
  const navScript = await fs.readFile(path.join(ROOT_DIR, 'src', 'scripts', 'nav.js'), 'utf8');
  const distNavScript = await fs.readFile(path.join(DIST_DIR, 'js', 'nav.js'), 'utf8');
  if (navScript !== distNavScript) {
    errors.push('dist/js/nav.js out of sync with src/scripts/nav.js');
  }
  if (/jxOfflineNotice|showOfflineNotice|\b(alert|confirm)\s*\(/.test(navScript)) {
    errors.push('src/scripts/nav.js still contains forbidden notice/alert/confirm logic');
  }

  for (const htmlFile of htmlFiles) {
    const html = await fs.readFile(htmlFile, 'utf8');
    const rel = path.relative(DIST_DIR, htmlFile).replace(/\\/g, '/');

    if (/\b(alert|confirm)\s*\(|<meta\s+http-equiv=["']refresh["']|jxOfflineNotice|showOfflineNotice/i.test(html)) {
      errors.push(`Forbidden blocking/refresh pattern in ${rel}`);
    }

    for (const m of html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>/gi)) {
      const href = m[1];
      if (href.startsWith('/go/')) {
        totalGoLinks++;
        pagesWithGo.add(rel);
        const slug = href.slice(4).split(/[?#]/)[0].replace(/\/+$/, '');
        if (!serviceMap.has(slug)) {
          errors.push(`Unknown /go/ slug "${href}" in ${rel}`);
        }
      } else if (href.startsWith('/brands/')) {
        totalBrandLinks++;
        const slug = href.slice('/brands/'.length).split(/[?#]/)[0].replace(/\/+$/, '');
        if (!serviceMap.has(slug)) {
          errors.push(`Dead /brands/ internal link "${href}" in ${rel}`);
        }
      } else if (/^https?:\/\//i.test(href)) {
        errors.push(`Exposed external http(s) <a href> "${href}" in ${rel}`);
      }
    }
  }

  // 3. Production HTTPS Functions Audit (functions/go/[id].js GET + HEAD + query + case)
  const brandResults = new Map(
    services.map((s) => [
      s.id,
      {
        id: s.id,
        name: s.name,
        hasCode: Boolean(extractInviteCode(s.url)),
        httpsFn: false,
        localhost302: false,
        fileClick: false
      }
    ])
  );

  for (const svc of services) {
    const url = `https://jichangjingxuan.homes/go/${svc.id}`;
    const getRes = await onRequestGet({
      params: { id: svc.id },
      request: new Request(url, { method: 'GET' }),
      env: {}
    });
    const headRes = await onRequestHead({
      params: { id: svc.id },
      request: new Request(url, { method: 'HEAD' }),
      env: {}
    });
    const loc = getRes.headers.get('location') || '';
    const headLoc = headRes.headers.get('location') || '';
    const okHeaders =
      getRes.headers.get('referrer-policy') === 'no-referrer' &&
      (getRes.headers.get('cache-control') || '').includes('no-store') &&
      getRes.headers.get('x-robots-tag') === 'noindex, nofollow';

    if (getRes.status === 302 && headRes.status === 302 && loc === svc.url && headLoc === svc.url && okHeaders) {
      brandResults.get(svc.id).httpsFn = true;
    } else {
      errors.push(
        `HTTPS Function /go/${svc.id} failed: get=${getRes.status}, head=${headRes.status}, locMatch=${loc === svc.url}, headers=${okHeaders}`
      );
    }
  }

  // Production edge cases: uppercase + trailing slash & query param preservation
  const edgeSlashRes = await onRequestGet({
    params: { id: 'SHANDIANSHU/' },
    request: new Request('https://jichangjingxuan.homes/go/SHANDIANSHU/'),
    env: {}
  });
  if (edgeSlashRes.status !== 302 || edgeSlashRes.headers.get('location') !== serviceMap.get('shandianshu').url) {
    errors.push(`HTTPS Function uppercase/slash /go/SHANDIANSHU/ failed: ${edgeSlashRes.status}`);
  }
  const edgeQueryRes = await onRequestGet({
    params: { id: 'shandianshu' },
    request: new Request('https://jichangjingxuan.homes/go/shandianshu?utm_source=audit'),
    env: {}
  });
  const qLoc = edgeQueryRes.headers.get('location') || '';
  if (edgeQueryRes.status !== 302 || !qLoc.includes('utm_source=audit') || !qLoc.includes('code=m28TvPVX')) {
    errors.push(`HTTPS Function query preservation failed: ${qLoc}`);
  }

  // 4. Localhost HTTP Preview Audit + Real Chromium Browser Verification (HTTP & file://)
  const server = createPreviewServer({
    distDir: ROOT_DIR,
    redirectsMap: loadDefaultRedirects()
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  for (const svc of services) {
    const rGet = await fetch(`${baseUrl}/go/${svc.id}`, { redirect: 'manual' });
    const rHead = await fetch(`${baseUrl}/go/${svc.id}/`, { method: 'HEAD', redirect: 'manual' });
    const loc = rGet.headers.get('location') || '';
    const headLoc = rHead.headers.get('location') || '';
    if (rGet.status === 302 && rHead.status === 302 && loc === svc.url && headLoc === svc.url) {
      brandResults.get(svc.id).localhost302 = true;
    } else {
      errors.push(`Localhost /go/${svc.id} failed: get=${rGet.status}, head=${rHead.status}`);
    }
  }

  const blockedOfflineMapRes = await fetch(`${baseUrl}/server/offline-go-map.js`);
  if (blockedOfflineMapRes.status !== 404) {
    errors.push(`/server/offline-go-map.js exposed on localhost with HTTP ${blockedOfflineMapRes.status}`);
  }

  const browserBin = await findBrowserBinary();
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'jx-go-audit-'));
  let browserProc = null;
  let cdp = null;

  try {
    const launched = await launchBrowser(browserBin, userDataDir);
    browserProc = launched.proc;
    cdp = new CdpClient(launched.wsUrl);
    await cdp.ready;

    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Network.enable', {}, sessionId);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);

    const runtimeErrors = [];
    cdp.on('Runtime.exceptionThrown', (msg) => {
      if (msg.sessionId === sessionId) {
        runtimeErrors.push(msg.params?.exceptionDetails?.text || 'Uncaught exception');
      }
    });

    // Helper: click CSS selector strictly (fail fast if missing) and assert browser requests exact target external URL
    async function mustClick(selector) {
      await evalJs(
        cdp,
        sessionId,
        `(() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          if (!el) throw new Error('Missing selector on ' + location.pathname + ': ' + ${JSON.stringify(selector)});
          el.scrollIntoView({ block: 'center' });
          el.click();
        })()`
      );
    }

    async function testClickExternalRedirect(selector, expectedUrl, contextLabel) {
      const navPromise = cdp.waitForEvent('Page.frameRequestedNavigation', sessionId, 8000);
      await mustClick(selector);
      const nav = await navPromise;
      await cdp.send('Page.stopLoading', {}, sessionId).catch(() => {});
      const hasNotice = await evalJs(cdp, sessionId, `Boolean(document.getElementById('jxOfflineNotice'))`).catch(() => false);
      if (nav.url !== expectedUrl || hasNotice) {
        errors.push(`[${contextLabel}] Click ${selector} failed: got "${nav.url}", notice=${hasNotice}`);
        return false;
      }
      return true;
    }

    // Helper: test HTTP mode click -> capture localhost 302 redirectResponse to external target
    async function testHttpModeRedirect(pageUrl, selector, svc) {
      await navigateAndSettle(cdp, sessionId, pageUrl);
      const httpNoOfflineGlobal = await evalJs(cdp, sessionId, `typeof window.__JX_OFFLINE_GO_MAP__ === 'undefined'`);
      if (!httpNoOfflineGlobal) {
        errors.push(`HTTP page ${pageUrl} unexpectedly defined __JX_OFFLINE_GO_MAP__`);
      }
      const redirectPromise = cdp.waitForEvent(
        'Network.requestWillBeSent',
        sessionId,
        8000,
        (p) => {
          const loc = p.redirectResponse?.headers?.Location || p.redirectResponse?.headers?.location || '';
          return p.redirectResponse && p.redirectResponse.status === 302 && loc === svc.url;
        }
      );
      await mustClick(selector);
      const redir = await redirectPromise;
      await cdp.send('Page.stopLoading', {}, sessionId).catch(() => {});
      const redirLoc = redir.redirectResponse.headers?.Location || redir.redirectResponse.headers?.location || '';
      if (redir.redirectResponse.status !== 302 || redirLoc !== svc.url) {
        errors.push(`[HTTP ${pageUrl}] Live /go/${svc.id} 302 redirect failed: loc=${redirLoc}`);
      }
    }

    // 4A. Localhost HTTP browser live tests: directory coupon filter, article brand link, footer link & live 302 click
    await navigateAndSettle(cdp, sessionId, `${baseUrl}/directory/`);
    const couponFilterRes = await evalJs(
      cdp,
      sessionId,
      `(() => {
        const btn = document.querySelector('.filter-btn[data-filter="coupon"]');
        if (!btn) throw new Error('Missing coupon filter button');
        btn.click();
        return document.querySelectorAll('#brandDirectoryGrid .brand-card:not([hidden])').length;
      })()`
    );
    if (couponFilterRes !== 16) {
      errors.push(`Localhost /directory/ coupon filter expected 16 brands, got ${couponFilterRes}`);
    }

    await navigateAndSettle(cdp, sessionId, `${baseUrl}/benchmarks/dedicated-line-airport-identification/`);
    const artNavDone = cdp.waitForEvent('Page.loadEventFired', sessionId, 10000);
    await mustClick('main a[href="/brands/bianyuanjiedian/"]');
    await artNavDone;
    const artBrandBodyLen = await evalJs(cdp, sessionId, `(document.querySelector('main')?.textContent || '').trim().length`);
    if (artBrandBodyLen < 500) {
      errors.push(`Article brand internal link landed on sparse/blank page (${artBrandBodyLen} chars)`);
    }

    await navigateAndSettle(cdp, sessionId, `${baseUrl}/`);
    const footerNavDone = cdp.waitForEvent('Page.loadEventFired', sessionId, 10000);
    await mustClick('footer a[href="/featured/shandianshu/"]');
    await footerNavDone;
    const footerBrandBodyLen = await evalJs(cdp, sessionId, `(document.querySelector('main')?.textContent || '').trim().length`);
    if (footerBrandBodyLen < 500) {
      errors.push(`Footer brand featured link landed on sparse/blank page (${footerBrandBodyLen} chars)`);
    }

    await testHttpModeRedirect(`${baseUrl}/`, `#brand-directory a[href="/go/shandianshu"]`, serviceMap.get('shandianshu'));

    // Reset target cleanly on about:blank after HTTP abort before starting file:// sequence
    await navigateAndSettle(cdp, sessionId, 'about:blank');

    // 4B. Local file:// real browser click test for ALL 23 brands on Homepage
    const rootFileUrl = pathToFileURL(path.join(ROOT_DIR, 'index.html')).href;
    await navigateAndSettle(cdp, sessionId, rootFileUrl);
    for (const svc of services) {
      const ok = await testClickExternalRedirect(
        `#brand-directory a[href="/go/${svc.id}"]`,
        svc.url,
        `file:// Home -> /go/${svc.id}`
      );
      if (ok) {
        brandResults.get(svc.id).fileClick = true;
      }
      // Re-anchor cleanly on root index.html for next click
      const currentHref = await evalJs(cdp, sessionId, `location.href`).catch(() => '');
      if (currentHref !== rootFileUrl) {
        await navigateAndSettle(cdp, sessionId, rootFileUrl);
      }
    }

    // 4C. Local file:// real browser click checks across Rankings, Directory, Reviews, Featured, Footer, Articles & Brand Detail Pages
    const extraFileChecks = [
      {
        file: path.join(ROOT_DIR, 'rankings', 'index.html'),
        sel: 'a[href="/go/jilianyun"]',
        svcId: 'jilianyun',
        label: 'file:// /rankings/ -> /go/jilianyun'
      },
      {
        file: path.join(ROOT_DIR, 'reviews', 'index.html'),
        sel: 'a[href="/go/shandianshu"]',
        svcId: 'shandianshu',
        label: 'file:// /reviews/ -> /go/shandianshu'
      },
      {
        file: path.join(ROOT_DIR, 'featured', 'shandianshu', 'index.html'),
        sel: 'a[href="/go/shandianshu"]',
        svcId: 'shandianshu',
        label: 'file:// /featured/shandianshu/ -> /go/shandianshu'
      },
      {
        file: path.join(ROOT_DIR, 'brands', 'shandianshu', 'index.html'),
        sel: 'a[href="/go/shandianshu"]',
        svcId: 'shandianshu',
        label: 'file:// /brands/shandianshu/ -> /go/shandianshu'
      },
      {
        file: path.join(ROOT_DIR, 'brands', 'yinxingren', 'index.html'),
        sel: 'a[href="/go/yinxingren"]',
        svcId: 'yinxingren',
        label: 'file:// /brands/yinxingren/ -> /go/yinxingren'
      },
      {
        file: path.join(ROOT_DIR, 'brands', 'sujie', 'index.html'),
        sel: 'a[href="/go/sujie"]',
        svcId: 'sujie',
        label: 'file:// /brands/sujie/ -> /go/sujie'
      }
    ];
    for (const chk of extraFileChecks) {
      await navigateAndSettle(cdp, sessionId, pathToFileURL(chk.file).href);
      await testClickExternalRedirect(chk.sel, serviceMap.get(chk.svcId).url, chk.label);
    }

    // Directory coupon filter + purchase click under file://
    await navigateAndSettle(cdp, sessionId, pathToFileURL(path.join(ROOT_DIR, 'directory', 'index.html')).href);
    const fileCouponCount = await evalJs(
      cdp,
      sessionId,
      `(() => {
        document.querySelector('.filter-btn[data-filter="coupon"]')?.click();
        return document.querySelectorAll('#brandDirectoryGrid .brand-card:not([hidden])').length;
      })()`
    );
    if (fileCouponCount !== 16) {
      errors.push(`file:// /directory/ coupon filter expected 16 brands, got ${fileCouponCount}`);
    }
    await testClickExternalRedirect('#brandDirectoryGrid a[href="/go/dalaoyun"]', serviceMap.get('dalaoyun').url, 'file:// /directory/ -> /go/dalaoyun');

    // Footer brand featured link under file://
    await navigateAndSettle(cdp, sessionId, rootFileUrl);
    const fileFooterLoad = cdp.waitForEvent('Page.loadEventFired', sessionId, 10000);
    await mustClick('footer a[href="/featured/shandianshu/"]');
    await fileFooterLoad;
    const fileFooterUrl = await evalJs(cdp, sessionId, `location.href`);
    if (!fileFooterUrl.endsWith('/featured/shandianshu/index.html')) {
      errors.push(`file:// footer link failed to open featured/shandianshu/index.html: ${fileFooterUrl}`);
    }

    if (runtimeErrors.length > 0) {
      errors.push(`Runtime JS errors during redirect audit: ${runtimeErrors.join(' | ')}`);
    }

    const summaryList = [...brandResults.values()];
    const all23Ok = summaryList.every((b) => b.hasCode && b.httpsFn && b.localhost302 && b.fileClick);
    if (!all23Ok && errors.length === 0) {
      errors.push('One or more brands did not pass full multi-environment verification');
    }

    if (errors.length > 0) {
      console.error(`[audit:redirects] 发现 ${errors.length} 项跳转兼容性问题:`);
      for (const e of errors) console.error('  - ' + e);
      process.exitCode = 1;
    } else {
      console.log(
        `[audit:redirects] 全站外部跳转兼容性审计通过！已检查 ${htmlFiles.length} 份静态页面（${totalGoLinks} 处 /go/ 入口分布于 ${pagesWithGo.size} 个页面，${totalBrandLinks} 处 /brands/ 品牌内链，0 死链、0 裸露 AFF 外链、0 阻拦弹窗/确认页）、统一映射表 4 源一致、HTTPS Functions GET+HEAD 302（含大小写/尾斜杠/参数透传）、localhost HTTP 302 + /server/offline-go-map.js 404 隔离，以及 23 家品牌在 file:// 下的真实点击直达与多页面/优惠码筛选/页脚内链实测全部通过。`
      );
      console.log(`[audit:redirects] 23家品牌三端校验矩阵=${JSON.stringify(summaryList)}`);
    }
  } finally {
    if (cdp) cdp.close();
    if (browserProc && !browserProc.killed) browserProc.kill();
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }
}

run().catch((err) => {
  console.error('[audit:redirects] 执行异常:', err);
  process.exit(1);
});
