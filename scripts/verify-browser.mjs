import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createPreviewServer, loadDefaultRedirects } from '../server/preview-server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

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

  waitForEvent(method, sessionId = undefined, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${method}`)), timeoutMs);
      const handler = (msg) => {
        if (sessionId && msg.sessionId !== sessionId) return;
        clearTimeout(timer);
        const list = this.listeners.get(method) || [];
        const idx = list.indexOf(handler);
        if (idx !== -1) list.splice(idx, 1);
        resolve(msg.params);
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
  await new Promise((r) => setTimeout(r, 120));
}

async function run() {
  const errors = [];
  const browserBin = await findBrowserBinary();
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'jx-edge-'));

  const server = createPreviewServer({
    distDir: ROOT_DIR,
    redirectsMap: loadDefaultRedirects()
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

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

    const runtimeErrors = [];
    cdp.on('Runtime.exceptionThrown', (msg) => {
      if (msg.sessionId === sessionId) {
        runtimeErrors.push(msg.params?.exceptionDetails?.text || 'Uncaught exception');
      }
    });
    cdp.on('Runtime.consoleAPICalled', (msg) => {
      if (msg.sessionId === sessionId && msg.params?.type === 'error') {
        runtimeErrors.push((msg.params.args || []).map((a) => a.value || a.description).join(' '));
      }
    });

    const viewports = [
      { name: 'Desktop', width: 1440, height: 900, mobile: false },
      { name: 'Tablet', width: 834, height: 1194, mobile: false },
      { name: 'Mobile', width: 390, height: 844, mobile: true }
    ];

    const keyRoutes = [
      '/',
      '/directory/',
      '/reviews/',
      '/pricing-guide/',
      '/budget-tiers/',
      '/budget-tiers/free/',
      '/tech-lab/',
      '/tech-lab/iepl/',
      '/tools/diagnostics/',
      '/ai-directory/',
      '/clients/',
      '/clients/windows/',
      '/clients/macos/',
      '/clients/ios/',
      '/clients/android/',
      '/brands/shandianshu/',
      '/benchmarks/2027-benchmark-scoring-framework/',
      '/articles/cheap-airport-8-to-15-yuan-tier-audit/',
      '/about/'
    ];

    const layoutMatrix = [];
    for (const vp of viewports) {
      await cdp.send(
        'Emulation.setDeviceMetricsOverride',
        {
          width: vp.width,
          height: vp.height,
          deviceScaleFactor: 1,
          mobile: vp.mobile
        },
        sessionId
      );

      for (const route of keyRoutes) {
        await navigateAndSettle(cdp, sessionId, `${baseUrl}${route}`);
        const metrics = await evalJs(
          cdp,
          sessionId,
          `(() => {
            const docEl = document.documentElement;
            const imgs = Array.from(document.querySelectorAll('img')).filter((img) => {
              const s = getComputedStyle(img);
              return s.display !== 'none' && s.visibility !== 'hidden';
            });
            const brokenImgs = imgs.filter((img) => !img.complete || img.naturalWidth === 0).map((i) => i.getAttribute('src'));
            const sidebar = document.querySelector('.sidebar');
            const bodyBg = getComputedStyle(document.body).backgroundColor;
            const sidebarBg = sidebar ? getComputedStyle(sidebar).backgroundColor : '';
            const primary = document.querySelector('.article-primary');
            const rail = document.querySelector('.context-rail');
            return {
              innerWidth: window.innerWidth,
              scrollWidth: docEl.scrollWidth,
              overflow: docEl.scrollWidth > window.innerWidth,
              visibleImgCount: imgs.length,
              brokenImgs,
              bodyBg,
              sidebarBg,
              hasRightRail: Boolean(rail),
              primaryWidth: primary ? Math.round(primary.getBoundingClientRect().width) : 0,
              primaryRight: primary ? Math.round(primary.getBoundingClientRect().right) : 0,
              railLeft: rail ? Math.round(rail.getBoundingClientRect().left) : 0,
              railTop: rail ? Math.round(rail.getBoundingClientRect().top) : 0,
              primaryBottom: primary ? Math.round(primary.getBoundingClientRect().bottom) : 0
            };
          })()`
        );

        layoutMatrix.push({ viewport: vp.name, route, ...metrics });
        if (metrics.overflow) {
          errors.push(`[${vp.name} ${vp.width}px] Horizontal overflow on ${route}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`);
        }
        if (metrics.brokenImgs.length > 0) {
          errors.push(`[${vp.name}] Broken images on ${route}: ${metrics.brokenImgs.join(', ')}`);
        }
        if (route === '/' && vp.name === 'Desktop') {
          if (metrics.sidebarBg !== 'rgb(42, 25, 38)') {
            errors.push(`Expected deep mulberry sidebar rgb(42, 25, 38), got ${metrics.sidebarBg}`);
          }
          if (metrics.bodyBg !== 'rgb(249, 247, 244)') {
            errors.push(`Expected alabaster body rgb(249, 247, 244), got ${metrics.bodyBg}`);
          }
        }
        if (vp.name === 'Desktop' && metrics.hasRightRail) {
          if (metrics.railLeft < metrics.primaryRight - 2) {
            errors.push(`[Desktop] Contextual rail overlaps primary prose on ${route}: railLeft=${metrics.railLeft}, primaryRight=${metrics.primaryRight}`);
          }
          if (metrics.primaryWidth < 560) {
            errors.push(`[Desktop] Primary prose too narrow on ${route}: ${metrics.primaryWidth}px`);
          }
        }
      }
    }

    // Interactive tests on Desktop (1440x900)
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
      sessionId
    );
    await navigateAndSettle(cdp, sessionId, `${baseUrl}/`);

    const desktopInteractive = await evalJs(
      cdp,
      sessionId,
      `(() => {
        const groupBtn = document.querySelector('.nav-group-toggle[data-group="clients"]');
        const groupList = document.getElementById('nav-group-clients');
        const beforeExpanded = groupBtn.getAttribute('aria-expanded');
        groupBtn.click();
        const afterExpanded = groupBtn.getAttribute('aria-expanded');
        const afterHidden = groupList.hidden;
        groupBtn.click(); // restore

        const collapseBtn = document.getElementById('sidebarCollapseBtn');
        const shell = document.getElementById('appShell');
        collapseBtn.click();
        const collapsedActive = shell.classList.contains('sidebar-collapsed');
        collapseBtn.click(); // restore
        const collapsedRestored = !shell.classList.contains('sidebar-collapsed');
        return { beforeExpanded, afterExpanded, afterHidden, collapsedActive, collapsedRestored };
      })()`
    );
    if (desktopInteractive.afterExpanded === desktopInteractive.beforeExpanded || !desktopInteractive.collapsedActive || !desktopInteractive.collapsedRestored) {
      errors.push(`Desktop sidebar toggle failure: ${JSON.stringify(desktopInteractive)}`);
    }

    // Interactive filter test on /directory/
    await navigateAndSettle(cdp, sessionId, `${baseUrl}/directory/`);
    const filterCheck = await evalJs(
      cdp,
      sessionId,
      `(() => {
        const btn8 = document.querySelector('.filter-btn[data-filter="entry8"]');
        const btnAll = document.querySelector('.filter-btn[data-filter="all"]');
        btn8.click();
        const count8 = document.querySelectorAll('#brandDirectoryGrid .brand-card:not([hidden])').length;
        btnAll.click();
        const countAll = document.querySelectorAll('#brandDirectoryGrid .brand-card:not([hidden])').length;
        return { count8, countAll };
      })()`
    );
    if (filterCheck.count8 !== 6 || filterCheck.countAll !== 23) {
      errors.push(`/directory/ filter check failed: ${JSON.stringify(filterCheck)}`);
    }

    // Browser history back/forward & independent article reload check
    await navigateAndSettle(cdp, sessionId, `${baseUrl}/`);
    await navigateAndSettle(cdp, sessionId, `${baseUrl}/benchmarks/2027-benchmark-scoring-framework/`);
    await evalJs(cdp, sessionId, `history.back()`);
    await new Promise((r) => setTimeout(r, 250));
    const backPath = await evalJs(cdp, sessionId, `location.pathname`);
    await evalJs(cdp, sessionId, `history.forward()`);
    await new Promise((r) => setTimeout(r, 250));
    const forwardPath = await evalJs(cdp, sessionId, `location.pathname`);
    if (backPath !== '/' || forwardPath !== '/benchmarks/2027-benchmark-scoring-framework/') {
      errors.push(`Browser history back/forward mismatch: back=${backPath}, forward=${forwardPath}`);
    }
    const reloadLoaded = cdp.waitForEvent('Page.loadEventFired', sessionId, 15000);
    await cdp.send('Page.reload', {}, sessionId);
    await reloadLoaded;
    const reloadH1 = await evalJs(cdp, sessionId, `document.querySelector('h1')?.textContent?.trim() || ''`);
    if (!reloadH1.includes('2027年机场精选评测怎么做')) {
      errors.push(`Direct reload on article page failed: h1="${reloadH1}"`);
    }

    // Interactive Mobile (390x844) drawer test
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
      sessionId
    );
    await navigateAndSettle(cdp, sessionId, `${baseUrl}/clients/windows/`);
    const mobileInteractive = await evalJs(
      cdp,
      sessionId,
      `(() => {
        const shell = document.getElementById('appShell');
        const openBtn = document.getElementById('mobileMenuBtn');
        const closeBtn = document.getElementById('mobileCloseBtn');
        openBtn.click();
        const opened = shell.classList.contains('mobile-nav-open');
        const activeLink = document.querySelector('.nav-item-link.is-active')?.getAttribute('href') || '';
        closeBtn.click();
        const closed = !shell.classList.contains('mobile-nav-open');
        return { opened, activeLink, closed };
      })()`
    );
    if (!mobileInteractive.opened || !mobileInteractive.closed || mobileInteractive.activeLink !== '/clients/windows/') {
      errors.push(`Mobile drawer interaction failed: ${JSON.stringify(mobileInteractive)}`);
    }

    // Verify direct local file opening (file: URL) at Desktop 1440x900
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
      sessionId
    );
    const rootIndexFileUrl = pathToFileURL(path.join(ROOT_DIR, 'index.html')).href;
    await navigateAndSettle(cdp, sessionId, rootIndexFileUrl);
    const fileModeHome = await evalJs(
      cdp,
      sessionId,
      `(() => {
        const imgs = Array.from(document.querySelectorAll('img')).filter((img) => {
          const s = getComputedStyle(img);
          return s.display !== 'none' && s.visibility !== 'hidden';
        });
        const brokenImgs = imgs.filter((img) => !img.complete || img.naturalWidth === 0).map((i) => i.getAttribute('src'));
        const sidebar = document.querySelector('.sidebar');
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          sidebarBg: sidebar ? getComputedStyle(sidebar).backgroundColor : '',
          bodyBg: getComputedStyle(document.body).backgroundColor,
          brokenImgs
        };
      })()`
    );
    if (
      fileModeHome.overflow ||
      fileModeHome.brokenImgs.length > 0 ||
      fileModeHome.sidebarBg !== 'rgb(42, 25, 38)' ||
      fileModeHome.bodyBg !== 'rgb(249, 247, 244)'
    ) {
      errors.push(`Local file mode home check failed: ${JSON.stringify(fileModeHome)}`);
    }

    const dirNavLoaded = cdp.waitForEvent('Page.loadEventFired', sessionId, 15000);
    await evalJs(cdp, sessionId, `document.querySelector('.nav-item-link[href="/directory/"]')?.click()`);
    await dirNavLoaded;
    await new Promise((r) => setTimeout(r, 150));
    const fileModeDir = await evalJs(
      cdp,
      sessionId,
      `(() => {
        const btn8 = document.querySelector('.filter-btn[data-filter="entry8"]');
        btn8?.click();
        return {
          url: location.href,
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          bodyBg: getComputedStyle(document.body).backgroundColor,
          count8: document.querySelectorAll('#brandDirectoryGrid .brand-card:not([hidden])').length
        };
      })()`
    );
    if (
      !fileModeDir.url.endsWith('/directory/index.html') ||
      fileModeDir.overflow ||
      fileModeDir.bodyBg !== 'rgb(249, 247, 244)' ||
      fileModeDir.count8 !== 6
    ) {
      errors.push(`Local file mode directory navigation/filter failed: ${JSON.stringify(fileModeDir)}`);
    }

    if (runtimeErrors.length > 0) {
      errors.push(`Browser console/runtime errors detected: ${runtimeErrors.join(' | ')}`);
    }

    if (errors.length > 0) {
      console.error(`[verify:browser] 发现 ${errors.length} 项真实浏览器问题:`);
      for (const e of errors) console.error('  - ' + e);
      process.exitCode = 1;
    } else {
      const checkedCount = layoutMatrix.length;
      const desktopSample = layoutMatrix.find((m) => m.viewport === 'Desktop' && m.route === '/clients/windows/');
      console.log(
        `[verify:browser] 无头 Chromium 多端实测全部通过！已实测 ${viewports.length} 档视口 × ${keyRoutes.length} 个核心页面 = ${checkedCount} 次页面渲染（0 横向滚动条、0 图片破损、0 JS 运行错误）；桌面端侧栏主题=${layoutMatrix[0].sidebarBg}、背景=${layoutMatrix[0].bodyBg}、正文区宽=${desktopSample.primaryWidth}px（右侧栏起始 x=${desktopSample.railLeft}px）；桌面折叠/展开、目录筛选(6/23)、历史前进后退、文章直刷与手机抽屉开关全部通过。`
      );
    }
  } finally {
    if (cdp) cdp.close();
    if (browserProc && !browserProc.killed) {
      browserProc.kill();
    }
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }
}

run().catch((err) => {
  console.error('[verify:browser] 执行异常:', err);
  process.exit(1);
});
