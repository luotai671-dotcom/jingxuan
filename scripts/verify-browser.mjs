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
      '/ai-directory/chatgpt/',
      '/ai-directory/chatgpt/chatgpt-usage-and-workflow-guide/',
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
        if (vp.name === 'Desktop' && route === '/') {
          if (metrics.bodyBg !== 'rgb(249, 247, 244)') {
            errors.push(`Expected alabaster body rgb(249, 247, 244), got ${metrics.bodyBg}`);
          }
        }
        if (vp.name === 'Desktop' && route === '/directory/') {
          if (metrics.sidebarBg !== 'rgb(42, 25, 38)') {
            errors.push(`Expected deep mulberry inner-page sidebar rgb(42, 25, 38), got ${metrics.sidebarBg}`);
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

    // Interactive sidebar & filter tests on inner page /directory/ (Desktop 1440x900)
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
      sessionId
    );
    await navigateAndSettle(cdp, sessionId, `${baseUrl}/directory/`);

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
      errors.push(`Desktop inner-page sidebar toggle failure: ${JSON.stringify(desktopInteractive)}`);
    }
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
        const topbar = document.querySelector('.home-topbar');
        const offlineMap = window.__JX_OFFLINE_GO_MAP__ || {};
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          topbarBg: topbar ? getComputedStyle(topbar).backgroundColor : '',
          bodyBg: getComputedStyle(document.body).backgroundColor,
          brokenImgs,
          offlineMapCount: Object.keys(offlineMap).length,
          offlineShandianshu: offlineMap.shandianshu || '',
          offlineDalaoyun: offlineMap.dalaoyun || '',
          hasOfflineNoticeEl: Boolean(document.getElementById('jxOfflineNotice'))
        };
      })()`
    );
    if (
      fileModeHome.overflow ||
      fileModeHome.brokenImgs.length > 0 ||
      fileModeHome.topbarBg !== 'rgb(22, 51, 46)' ||
      fileModeHome.bodyBg !== 'rgb(249, 247, 244)' ||
      fileModeHome.offlineMapCount !== 23 ||
      !fileModeHome.offlineShandianshu.includes('code=m28TvPVX') ||
      !fileModeHome.offlineDalaoyun.includes('code=GQ6CL6Km') ||
      fileModeHome.hasOfflineNoticeEl
    ) {
      errors.push(`Local file mode home check failed: ${JSON.stringify(fileModeHome)}`);
    }

    // Verify clicking /go/shandianshu and /go/dalaoyun over file:// navigates directly without any blocking popup
    const shandianshuReq = cdp.waitForEvent('Page.frameRequestedNavigation', sessionId, 8000);
    await evalJs(cdp, sessionId, `document.querySelector('#brand-directory a[href="/go/shandianshu"]')?.click()`);
    const shandianshuNav = await shandianshuReq;
    await cdp.send('Page.stopLoading', {}, sessionId).catch(() => {});
    const noticeAfterShandianshu = await evalJs(cdp, sessionId, `Boolean(document.getElementById('jxOfflineNotice'))`);
    if (shandianshuNav.url !== 'https://chenpin.shandianshuaff.com/#/?code=m28TvPVX' || noticeAfterShandianshu) {
      errors.push(`Local file /go/shandianshu direct navigation failed: url=${shandianshuNav.url}, notice=${noticeAfterShandianshu}`);
    }

    await navigateAndSettle(cdp, sessionId, rootIndexFileUrl);
    const dalaoyunReq = cdp.waitForEvent('Page.frameRequestedNavigation', sessionId, 8000);
    await evalJs(cdp, sessionId, `document.querySelector('#brand-directory a[href="/go/dalaoyun"]')?.click()`);
    const dalaoyunNav = await dalaoyunReq;
    await cdp.send('Page.stopLoading', {}, sessionId).catch(() => {});
    const noticeAfterDalaoyun = await evalJs(cdp, sessionId, `Boolean(document.getElementById('jxOfflineNotice'))`);
    if (dalaoyunNav.url !== 'https://chenpin01.dalaoyunaff.com/#/?code=GQ6CL6Km' || noticeAfterDalaoyun) {
      errors.push(`Local file /go/dalaoyun direct navigation failed: url=${dalaoyunNav.url}, notice=${noticeAfterDalaoyun}`);
    }

    // Verify depth-2 brand detail page under file:// resolves ../../server/offline-go-map.js and navigates directly
    const brandDetailFileUrl = pathToFileURL(path.join(ROOT_DIR, 'brands', 'shandianshu', 'index.html')).href;
    await navigateAndSettle(cdp, sessionId, brandDetailFileUrl);
    const brandDetailReq = cdp.waitForEvent('Page.frameRequestedNavigation', sessionId, 8000);
    await evalJs(cdp, sessionId, `document.querySelector('a[href="/go/shandianshu"]')?.click()`);
    const brandDetailNav = await brandDetailReq;
    await cdp.send('Page.stopLoading', {}, sessionId).catch(() => {});
    if (brandDetailNav.url !== 'https://chenpin.shandianshuaff.com/#/?code=m28TvPVX') {
      errors.push(`Local file depth-2 /brands/shandianshu/ purchase CTA navigation failed: ${brandDetailNav.url}`);
    }

    await navigateAndSettle(cdp, sessionId, rootIndexFileUrl);

    const dirNavLoaded = cdp.waitForEvent('Page.loadEventFired', sessionId, 15000);
    await evalJs(cdp, sessionId, `document.querySelector('#homeTopNav a[href="/directory/"]')?.click()`);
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

    // Homepage 7-resolution Top Horizontal Nav + Two-Column layout & live click-through acceptance suite
    const homeBreakpoints = [
      { label: 'WideDesktop-1920', width: 1920, height: 1080, mobile: false },
      { label: 'Desktop-1600', width: 1600, height: 900, mobile: false },
      { label: 'Desktop-1440', width: 1440, height: 900, mobile: false },
      { label: 'Laptop-1366', width: 1366, height: 768, mobile: false },
      { label: 'Tablet-1024', width: 1024, height: 768, mobile: false },
      { label: 'Tablet-768', width: 768, height: 1024, mobile: false },
      { label: 'Mobile-390', width: 390, height: 844, mobile: true }
    ];
    const homeMeasurements = [];

    for (const bp of homeBreakpoints) {
      await cdp.send(
        'Emulation.setDeviceMetricsOverride',
        { width: bp.width, height: bp.height, deviceScaleFactor: bp.mobile ? 2 : 1, mobile: bp.mobile },
        sessionId
      );
      await navigateAndSettle(cdp, sessionId, `${baseUrl}/`);
      const geo = await evalJs(
        cdp,
        sessionId,
        `(() => {
          const docClientW = document.documentElement.clientWidth;
          const topbar = document.querySelector('.home-topbar');
          const topbarInner = document.querySelector('.home-topbar-inner');
          const footerInner = document.querySelector('.page-home .footer-inner');
          const topNav = document.getElementById('homeTopNav');
          const navToggle = document.getElementById('homeNavToggle');
          const navLinks = Array.from(document.querySelectorAll('#homeTopNav .home-topnav-link'));
          const navTops = navLinks.map((a) => Math.round(a.getBoundingClientRect().top));
          const navMaxHeight = Math.max(0, ...navLinks.map((a) => Math.round(a.getBoundingClientRect().height)));
          const wrap = document.querySelector('.home-layout-wrap');
          const hero = document.getElementById('hero');
          const recCards = Array.from(document.querySelectorAll('#recommendations .card'));
          const recTops = recCards.map((c) => Math.round(c.getBoundingClientRect().top));
          const brandCards = Array.from(document.querySelectorAll('#brand-directory .brand-card'));
          const brandFirstTop = brandCards.length ? Math.round(brandCards[0].getBoundingClientRect().top) : 0;
          const brandRow1Count = brandCards.filter((c) => Math.abs(Math.round(c.getBoundingClientRect().top) - brandFirstTop) <= 6).length;
          const brandCardWidth = brandCards.length ? Math.round(brandCards[0].getBoundingClientRect().width) : 0;
          const brandQuickList = document.querySelector('#rail-brands-quick .rail-brand-list');
          const main = document.querySelector('.home-main-column');
          const right = document.querySelector('.home-right-rail');
          const rightBody = document.getElementById('homeRightRailBody');
          const rightPanel = document.querySelector('.home-right-rail .rail-panel');
          const toggle = document.getElementById('homeRightRailToggle');
          const wr = wrap.getBoundingClientRect();
          const tr = topbarInner.getBoundingClientRect();
          const fir = footerInner.getBoundingClientRect();
          const hr = hero.getBoundingClientRect();
          const mr = main.getBoundingClientRect();
          const rr = right.getBoundingClientRect();
          const brokenBtns = Array.from(document.querySelectorAll('.page-home .card .btn, .page-home .brand-card .btn, .page-home .hero-actions .btn')).filter((b) => {
            const br = b.getBoundingClientRect();
            const cr = b.closest('.card, .brand-card, .hero-actions').getBoundingClientRect();
            return br.width === 0 || br.right > cr.right + 2;
          }).length;
          let overlappingBtnPairs = 0;
          for (const group of document.querySelectorAll('.page-home .hero-actions, .page-home .card-footer-actions')) {
            const btns = Array.from(group.querySelectorAll('.btn')).filter((b) => getComputedStyle(b).display !== 'none');
            for (let i = 0; i < btns.length; i += 1) {
              for (let j = i + 1; j < btns.length; j += 1) {
                const a = btns[i].getBoundingClientRect();
                const b = btns[j].getBoundingClientRect();
                if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) {
                  overlappingBtnPairs += 1;
                }
              }
            }
          }
          const clippedTextNodes = Array.from(
            document.querySelectorAll('.page-home .btn, .page-home .home-topnav-link, .page-home h1, .page-home h2, .page-home h3, .page-home h4, .page-home .rail-brand-meta')
          )
            .filter((el) => el.offsetParent !== null && el.scrollWidth > el.clientWidth + 2)
            .map((el) => el.className + ':' + el.textContent.trim().slice(0, 24));
          return {
            docClientW,
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            overflow: document.documentElement.scrollWidth > window.innerWidth,
            hasLeftSidebar: Boolean(document.querySelector('.home-left-column, .page-home .sidebar')),
            topbarBg: topbar ? getComputedStyle(topbar).backgroundColor : '',
            navCount: navLinks.length,
            navSingleLine: navLinks.length === 8 && (Math.max(...navTops) - Math.min(...navTops) <= 4) && navMaxHeight <= 40,
            navDisplay: getComputedStyle(topNav).display,
            navToggleDisplay: getComputedStyle(navToggle).display,
            wrapWidth: Math.round(wr.width),
            wrapLeft: Math.round(wr.left),
            wrapRightMargin: Math.round(docClientW - wr.right),
            topbarLeftDiff: Math.round(Math.abs(tr.left - wr.left)),
            footerLeftDiff: Math.round(Math.abs(fir.left - wr.left)),
            heroHeight: Math.round(hr.height),
            recCount: recCards.length,
            recSingleRow: recCards.length === 3 && (Math.max(...recTops) - Math.min(...recTops) <= 4),
            brandCount: brandCards.length,
            brandRow1Count,
            brandCardWidth,
            brandScrollable: brandQuickList ? (brandQuickList.scrollHeight > brandQuickList.clientHeight && brandQuickList.clientHeight <= 265) : false,
            mainWidth: Math.round(mr.width),
            mainTop: Math.round(mr.top),
            mainLeft: Math.round(mr.left),
            mainRight: Math.round(mr.right),
            mainBottom: Math.round(mr.bottom),
            rightWidth: Math.round(rr.width),
            rightTop: Math.round(rr.top),
            rightLeft: Math.round(rr.left),
            rightPanelDisplay: rightPanel ? getComputedStyle(rightPanel).display : '',
            brokenBtns,
            overlappingBtnPairs,
            clippedTextNodes,
            rightSections: document.querySelectorAll('#homeRightRailBody .rail-section').length,
            brandQuickRows: document.querySelectorAll('#rail-brands-quick .rail-brand-row').length,
            tocLinks: document.querySelectorAll('#rail-toc .rail-toc-list a').length,
            rightBodyDisplay: getComputedStyle(rightBody).display,
            toggleDisplay: getComputedStyle(toggle).display
          };
        })()`
      );
      homeMeasurements.push({ label: bp.label, ...geo });
      if (geo.overflow) {
        errors.push(`[Home ${bp.label}] Horizontal overflow: scrollWidth=${geo.scrollWidth} > innerWidth=${geo.innerWidth}`);
      }
      if (geo.hasLeftSidebar) {
        errors.push(`[Home ${bp.label}] Unexpected left sidebar element rendered on homepage`);
      }
      if (geo.brokenBtns > 0 || geo.overlappingBtnPairs > 0) {
        errors.push(`[Home ${bp.label}] Button overflow/overlap detected: broken=${geo.brokenBtns}, overlapPairs=${geo.overlappingBtnPairs}`);
      }
      if (geo.clippedTextNodes.length > 0) {
        errors.push(`[Home ${bp.label}] Clipped/truncated text detected: ${geo.clippedTextNodes.join(', ')}`);
      }
      if (geo.brandCardWidth < 270 || geo.brandCardWidth > 490) {
        errors.push(`[Home ${bp.label}] Brand card width outside 270-490px reasonable bounds: ${geo.brandCardWidth}px`);
      }

      if (bp.width === 1920 || bp.width === 1600 || bp.width === 1440 || bp.width === 1366) {
        const gap = geo.rightLeft - geo.mainRight;
        if (!geo.navSingleLine || geo.navToggleDisplay !== 'none') {
          errors.push(`[Home ${bp.width}] Desktop top horizontal nav wrapped or showed mobile toggle: ${JSON.stringify(geo)}`);
        }
        if (geo.wrapWidth > 1500) {
          errors.push(`[Home ${bp.width}] Container exceeds 1500px max-width: wrapWidth=${geo.wrapWidth}`);
        }
        if ((bp.width === 1920 || bp.width === 1600) && (Math.abs(geo.wrapLeft - geo.wrapRightMargin) > 2 || geo.topbarLeftDiff > 2 || geo.footerLeftDiff > 2)) {
          errors.push(`[Home ${bp.width}] Page centering asymmetry: left=${geo.wrapLeft}, rightMargin=${geo.wrapRightMargin}, topbarDiff=${geo.topbarLeftDiff}, footerDiff=${geo.footerLeftDiff}`);
        }
        if (Math.abs(geo.rightTop - geo.mainTop) > 2) {
          errors.push(`[Home ${bp.width}] Main & right rail not top-aligned: mainTop=${geo.mainTop}, rightTop=${geo.rightTop}`);
        }
        if (geo.mainWidth < 980 || geo.rightWidth < 250 || geo.rightWidth > 280) {
          errors.push(`[Home ${bp.width}] Column widths outside target (>=980 main / 250-280 right): main=${geo.mainWidth}, right=${geo.rightWidth}`);
        }
        if (gap < 20 || gap > 24) {
          errors.push(`[Home ${bp.width}] Column gap outside 20-24px: gap=${gap}`);
        }
        if (geo.heroHeight < 220 || geo.heroHeight > 280) {
          errors.push(`[Home ${bp.width}] Hero height outside 220-280px target: heroHeight=${geo.heroHeight}px`);
        }
        if (geo.recCount !== 3 || !geo.recSingleRow) {
          errors.push(`[Home ${bp.width}] Recommendations 3 cards not laid out in one horizontal row: ${JSON.stringify(geo)}`);
        }
        if (geo.brandCount !== 23 || geo.brandRow1Count !== 3) {
          errors.push(`[Home ${bp.width}] Expected 23 brand cards in 3-col desktop grid (row1=${geo.brandRow1Count}): count=${geo.brandCount}`);
        }
        if (geo.rightSections !== 5 || geo.brandQuickRows !== 23 || geo.tocLinks < 7 || !geo.brandScrollable) {
          errors.push(`[Home ${bp.width}] Populated right-rail counts or scroll mismatch: ${JSON.stringify(geo)}`);
        }
        const bottomScrollCheck = await evalJs(
          cdp,
          sessionId,
          `(() => {
            window.scrollTo(0, document.documentElement.scrollHeight);
            const rr = document.querySelector('.home-right-rail').getBoundingClientRect();
            const fr = document.querySelector('.site-footer').getBoundingClientRect();
            return { rightBottom: Math.round(rr.bottom), footerTop: Math.round(fr.top) };
          })()`
        );
        if (bottomScrollCheck.rightBottom > bottomScrollCheck.footerTop + 2) {
          errors.push(`[Home ${bp.width}] Sticky right rail overlaps footer on scroll: ${JSON.stringify(bottomScrollCheck)}`);
        }
      } else if (bp.width === 1024 || bp.width === 768) {
        if (geo.brandRow1Count !== 2) {
          errors.push(`[Home ${bp.width}] Expected 2-col brand grid at ${bp.width}px, got row1Count=${geo.brandRow1Count}`);
        }
        if (geo.navToggleDisplay === 'none' || geo.navDisplay !== 'none') {
          errors.push(`[Home 768] Portrait tablet should collapse topnav into #homeNavToggle: ${JSON.stringify(geo)}`);
        }
        if (geo.rightTop < geo.mainBottom - 2 || geo.rightPanelDisplay !== 'grid') {
          errors.push(`[Home 768] Tablet right rail should sit below main in 2-col grid: rightTop=${geo.rightTop}, mainBottom=${geo.mainBottom}, display=${geo.rightPanelDisplay}`);
        }
        const tabNavTest = await evalJs(
          cdp,
          sessionId,
          `(() => {
            const btn = document.getElementById('homeNavToggle');
            const nav = document.getElementById('homeTopNav');
            btn.click();
            const openDisplay = getComputedStyle(nav).display;
            const openOverflow = document.documentElement.scrollWidth > window.innerWidth;
            btn.click();
            const closedDisplay = getComputedStyle(nav).display;
            return { openDisplay, openOverflow, closedDisplay };
          })()`
        );
        if (tabNavTest.openDisplay !== 'grid' || tabNavTest.openOverflow || tabNavTest.closedDisplay !== 'none') {
          errors.push(`[Home 768] Tablet #homeNavToggle drawer check failed: ${JSON.stringify(tabNavTest)}`);
        }
      } else if (bp.width === 390) {
        if (geo.brandRow1Count !== 1) {
          errors.push(`[Home 390] Expected 1-col brand grid at 390px, got row1Count=${geo.brandRow1Count}`);
        }
        if (
          geo.mainWidth < 350 ||
          geo.navToggleDisplay === 'none' ||
          geo.navDisplay !== 'none' ||
          geo.toggleDisplay === 'none' ||
          geo.rightBodyDisplay !== 'none'
        ) {
          errors.push(`[Home 390] Mobile layout or collapsed controls assertion failed: ${JSON.stringify(geo)}`);
        }
        const mobileToggles = await evalJs(
          cdp,
          sessionId,
          `(() => {
            const nBtn = document.getElementById('homeNavToggle');
            const nNav = document.getElementById('homeTopNav');
            nBtn.click();
            const nExpanded = getComputedStyle(nNav).display;
            const nOverflow = document.documentElement.scrollWidth > window.innerWidth;
            nBtn.click();
            const nCollapsed = getComputedStyle(nNav).display;

            const rBtn = document.getElementById('homeRightRailToggle');
            const rBody = document.getElementById('homeRightRailBody');
            rBtn.click();
            const rExpanded = getComputedStyle(rBody).display;
            const rOverflow = document.documentElement.scrollWidth > window.innerWidth;
            rBtn.click();
            const rCollapsed = getComputedStyle(rBody).display;
            return { nExpanded, nOverflow, nCollapsed, rExpanded, rOverflow, rCollapsed };
          })()`
        );
        if (
          mobileToggles.nExpanded !== 'grid' ||
          mobileToggles.nOverflow ||
          mobileToggles.nCollapsed !== 'none' ||
          mobileToggles.rExpanded !== 'block' ||
          mobileToggles.rOverflow ||
          mobileToggles.rCollapsed !== 'none'
        ) {
          errors.push(`[Home 390] Mobile topnav/right-rail toggles failed: ${JSON.stringify(mobileToggles)}`);
        }
      }
    }

    // Live functional & SEO/GEO checks on Homepage (Desktop 1440x900)
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
      sessionId
    );
    await navigateAndSettle(cdp, sessionId, `${baseUrl}/`);

    const seoCheck = await evalJs(
      cdp,
      sessionId,
      `(() => {
        const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
        const desc = document.querySelector('meta[name="description"]')?.getAttribute('content') || '';
        const ldTypes = Array.from(document.querySelectorAll('script[type="application/ld+json"]')).flatMap((s) => {
          try {
            const parsed = JSON.parse(s.textContent);
            return [parsed['@type']];
          } catch {
            return [];
          }
        });
        return {
          titleLen: document.title.trim().length,
          descLen: desc.trim().length,
          canonical,
          h1Count: document.querySelectorAll('h1').length,
          ldTypes,
          hasOfflineGlobalOnHttp: typeof window.__JX_OFFLINE_GO_MAP__ !== 'undefined',
          hasOfflineScriptTagOnHttp: Boolean(document.querySelector('script[src*="offline-go-map"]'))
        };
      })()`
    );
    if (
      seoCheck.titleLen < 10 ||
      seoCheck.descLen < 20 ||
      seoCheck.canonical !== 'https://jichangjingxuan.homes/' ||
      seoCheck.h1Count !== 1 ||
      !seoCheck.ldTypes.includes('WebSite') ||
      !seoCheck.ldTypes.includes('Organization') ||
      !seoCheck.ldTypes.includes('FAQPage') ||
      seoCheck.hasOfflineGlobalOnHttp ||
      seoCheck.hasOfflineScriptTagOnHttp
    ) {
      errors.push(`Homepage SEO/GEO/HTTP-mode verification failed: ${JSON.stringify(seoCheck)}`);
    }

    const topNavHrefs = await evalJs(
      cdp,
      sessionId,
      `Array.from(document.querySelectorAll('#homeTopNav .home-topnav-link')).map((a) => a.getAttribute('href'))`
    );
    for (const href of topNavHrefs) {
      const r = await fetch(`${baseUrl}${href}`);
      if (r.status !== 200) {
        errors.push(`Top nav URL ${href} returned HTTP ${r.status}`);
      }
    }

    const tocNav = await evalJs(
      cdp,
      sessionId,
      `(() => {
        const a = document.querySelector('#rail-toc a[href="#home-h2-price"]');
        a.click();
        const target = document.getElementById('home-h2-price');
        return { hash: location.hash, top: Math.round(target.getBoundingClientRect().top) };
      })()`
    );
    if (tocNav.hash !== '#home-h2-price') {
      errors.push(`Right-rail TOC click failed: ${JSON.stringify(tocNav)}`);
    }

    const clickChecks = [
      { sel: '#homeTopNav a[href="/reviews/"]', expectPath: '/reviews/', expectMinChars: 1200, label: 'Top nav Airport Recommendations' },
      { sel: '#brand-directory a[href="/brands/shandianshu/"]', expectPath: '/brands/shandianshu/', expectMinChars: 800, label: 'Brand detail page' },
      { sel: '#core-questions .question-card h3 a', expectPath: '/benchmarks/', expectMinChars: 1400, label: '20 core question article' },
      { sel: '#latest-articles .article-stream-row h3 a', expectPath: '/articles/', expectMinChars: 1400, label: 'Latest stream article' },
      { sel: '#recommendations a[href="/budget-tiers/"]', expectPath: '/budget-tiers/', expectMinChars: 1200, label: 'Recommendations Budget Tiers' },
      { sel: '#rail-hot-topics a[href="/ai-directory/"]', expectPath: '/ai-directory/', expectMinCards: 11, label: 'Right rail AI Tools Hub' },
      { sel: '#rail-faq-quick a[href="/pricing-guide/#page-faq"]', expectPath: '/pricing-guide/', expectId: 'page-faq', label: 'Right rail FAQ link' },
      { sel: '#tech-and-clients a[href="/tools/diagnostics/#dns-leak"]', expectPath: '/tools/diagnostics/', expectId: 'dns-leak', label: 'Main hub diagnostic DNS anchor' },
      { sel: '#tech-and-clients a[href="/clients/macos/"]', expectPath: '/clients/macos/', expectMinChars: 1400, label: 'Main hub macOS client tutorial' }
    ];
    for (const chk of clickChecks) {
      await navigateAndSettle(cdp, sessionId, `${baseUrl}/`);
      const navDone = cdp.waitForEvent('Page.loadEventFired', sessionId, 15000);
      await evalJs(cdp, sessionId, `document.querySelector('${chk.sel}').click()`);
      await navDone;
      await new Promise((r) => setTimeout(r, 120));
      const res = await evalJs(
        cdp,
        sessionId,
        `(() => ({
          path: location.pathname,
          h1: document.querySelector('h1')?.textContent?.trim() || '',
          mainLen: (document.querySelector('main')?.textContent || '').replace(/\\s+/g, '').length,
          hasTargetId: ${chk.expectId ? `Boolean(document.getElementById('${chk.expectId}'))` : 'true'},
          aiCards: document.querySelectorAll('.ai-tool-card').length
        }))()`
      );
      if (
        !res.path.startsWith(chk.expectPath) ||
        !res.h1 ||
        !res.hasTargetId ||
        (chk.expectMinChars && res.mainLen < chk.expectMinChars) ||
        (chk.expectMinCards && res.aiCards < chk.expectMinCards)
      ) {
        errors.push(`Live click-through failed [${chk.label}]: ${JSON.stringify(res)}`);
      }
    }

    // AI Directory interactive 11-category navigation, history, reload & standalone route tests
    await navigateAndSettle(cdp, sessionId, `${baseUrl}/ai-directory/`);
    const aiTabIds = [
      'chatgpt',
      'claude',
      'gemini',
      'perplexity',
      'cursor',
      'github-copilot',
      'codex',
      'ai-coding-tools',
      'ai-image-tools',
      'ai-video-tools',
      'ai-voice-tools'
    ];
    for (const toolId of aiTabIds) {
      const clicked = await evalJs(
        cdp,
        sessionId,
        `(() => {
          const btn = document.querySelector('#aiCategoryBar .ai-cat-tab[data-tool-id="${toolId}"]');
          if (!btn) return { ok: false, reason: 'missing tab' };
          btn.click();
          const panel = document.getElementById('aiSpotlightPanel');
          return {
            ok: true,
            activeAttr: panel?.getAttribute('data-active-tool') || '',
            title: document.getElementById('aiSpotlightTitle')?.textContent?.trim() || '',
            selected: btn.getAttribute('aria-selected'),
            hash: location.hash,
            articleLinks: panel?.querySelectorAll('.ai-spotlight-article-item a').length || 0,
            faqCount: panel?.querySelectorAll('.ai-spotlight-faqs details.faq-item').length || 0,
            hasResetBtn: Boolean(document.getElementById('aiResetToHubBtn'))
          };
        })()`
      );
      if (
        !clicked.ok ||
        clicked.activeAttr !== toolId ||
        clicked.selected !== 'true' ||
        clicked.hash !== `#tool-${toolId}` ||
        clicked.articleLinks < 2 ||
        clicked.faqCount < 2 ||
        !clicked.hasResetBtn
      ) {
        errors.push(`AI tab interaction failed for ${toolId}: ${JSON.stringify(clicked)}`);
      }
    }

    // Back / Forward across AI tabs
    await evalJs(cdp, sessionId, 'history.back()');
    await new Promise((r) => setTimeout(r, 150));
    const afterBack = await evalJs(
      cdp,
      sessionId,
      `({ active: document.getElementById('aiSpotlightPanel')?.getAttribute('data-active-tool'), hash: location.hash })`
    );
    if (afterBack.active !== 'ai-video-tools' || afterBack.hash !== '#tool-ai-video-tools') {
      errors.push(`AI history.back() failed: ${JSON.stringify(afterBack)}`);
    }
    await evalJs(cdp, sessionId, 'history.forward()');
    await new Promise((r) => setTimeout(r, 150));
    const afterForward = await evalJs(
      cdp,
      sessionId,
      `({ active: document.getElementById('aiSpotlightPanel')?.getAttribute('data-active-tool'), hash: location.hash })`
    );
    if (afterForward.active !== 'ai-voice-tools' || afterForward.hash !== '#tool-ai-voice-tools') {
      errors.push(`AI history.forward() failed: ${JSON.stringify(afterForward)}`);
    }

    // Reload directly on #tool-cursor (leave page first so Page.loadEventFired triggers cleanly, then reload) -> non-blank & Cursor restored
    await navigateAndSettle(cdp, sessionId, `${baseUrl}/`);
    await navigateAndSettle(cdp, sessionId, `${baseUrl}/ai-directory/#tool-cursor`);
    const reloadCursorDone = cdp.waitForEvent('Page.loadEventFired', sessionId, 15000);
    await cdp.send('Page.reload', {}, sessionId);
    await reloadCursorDone;
    await new Promise((r) => setTimeout(r, 150));
    const cursorReload = await evalJs(
      cdp,
      sessionId,
      `({
        active: document.getElementById('aiSpotlightPanel')?.getAttribute('data-active-tool'),
        title: document.getElementById('aiSpotlightTitle')?.textContent?.trim() || '',
        selected: document.querySelector('#aiCategoryBar .ai-cat-tab[data-tool-id="cursor"]')?.getAttribute('aria-selected')
      })`
    );
    if (cursorReload.active !== 'cursor' || !cursorReload.title.includes('Cursor') || cursorReload.selected !== 'true') {
      errors.push(`AI hash reload failed on #tool-cursor: ${JSON.stringify(cursorReload)}`);
    }

    // Clicking "返回 AI 工具导航中心" resets spotlight cleanly to all-category hub overview
    const hubReset = await evalJs(
      cdp,
      sessionId,
      `(() => {
        document.getElementById('aiResetToHubBtn')?.click();
        return {
          active: document.getElementById('aiSpotlightPanel')?.getAttribute('data-active-tool'),
          hubCards: document.querySelectorAll('.ai-hub-index-card').length,
          hash: location.hash
        };
      })()`
    );
    if (hubReset.active !== 'all' || hubReset.hubCards !== 11 || hubReset.hash !== '#aiCategoryBar') {
      errors.push(`AI reset-to-hub button failed: ${JSON.stringify(hubReset)}`);
    }

    // Standalone category page -> reload -> return-to-hub -> reload -> deep-dive article
    await navigateAndSettle(cdp, sessionId, `${baseUrl}/ai-directory/claude/`);
    const reloadClaudeDone = cdp.waitForEvent('Page.loadEventFired', sessionId, 15000);
    await cdp.send('Page.reload', {}, sessionId);
    await reloadClaudeDone;
    await new Promise((r) => setTimeout(r, 150));
    const claudePageCheck = await evalJs(
      cdp,
      sessionId,
      `(() => {
        const firstArt = document.querySelector('#tool-articles + p + .grid-3 article a, .content-article .grid-3 article a');
        return {
          h1: document.querySelector('h1')?.textContent?.trim() || '',
          hasHubLink: Boolean(document.querySelector('a[href="/ai-directory/"]')),
          firstArticleHref: firstArt?.getAttribute('href') || '',
          faqs: document.querySelectorAll('#page-faq .faq-item').length
        };
      })()`
    );
    if (!claudePageCheck.h1.includes('Claude') || !claudePageCheck.hasHubLink || !claudePageCheck.firstArticleHref.startsWith('/ai-directory/claude/') || claudePageCheck.faqs < 2) {
      errors.push(`Standalone AI category check failed on /ai-directory/claude/: ${JSON.stringify(claudePageCheck)}`);
    } else {
      const artNav = cdp.waitForEvent('Page.loadEventFired', sessionId, 15000);
      await evalJs(cdp, sessionId, `document.querySelector('.content-article .grid-3 article h3 a').click()`);
      await artNav;
      await new Promise((r) => setTimeout(r, 120));
      const artRes = await evalJs(
        cdp,
        sessionId,
        `({ path: location.pathname, h1: document.querySelector('h1')?.textContent?.trim() || '', len: (document.querySelector('main')?.textContent || '').replace(/\\s+/g, '').length })`
      );
      if (!artRes.path.startsWith('/ai-directory/claude/') || !artRes.h1 || artRes.len < 1800) {
        errors.push(`AI standalone -> article navigation failed: ${JSON.stringify(artRes)}`);
      }
      // Return via browser Back to /ai-directory/claude/ then click "返回 AI 工具导航中心"
      await navigateAndSettle(cdp, sessionId, `${baseUrl}/ai-directory/claude/`);
      const hubNav = cdp.waitForEvent('Page.loadEventFired', sessionId, 15000);
      await evalJs(cdp, sessionId, `document.querySelector('a[href="/ai-directory/"]').click()`);
      await hubNav;
      await new Promise((r) => setTimeout(r, 120));
      const backHubPath = await evalJs(cdp, sessionId, 'location.pathname');
      if (backHubPath !== '/ai-directory/') {
        errors.push(`Standalone return-to-hub link failed, landed on ${backHubPath}`);
      }
    }

    // Mobile 390px touch-viewport check on interactive tabs
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, sessionId);
    await navigateAndSettle(cdp, sessionId, `${baseUrl}/ai-directory/`);
    const mobileAiCheck = await evalJs(
      cdp,
      sessionId,
      `(() => {
        const tab = document.querySelector('#aiCategoryBar .ai-cat-tab[data-tool-id="gemini"]');
        tab?.click();
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          active: document.getElementById('aiSpotlightPanel')?.getAttribute('data-active-tool')
        };
      })()`
    );
    if (mobileAiCheck.overflow || mobileAiCheck.active !== 'gemini') {
      errors.push(`Mobile 390px AI interaction check failed: ${JSON.stringify(mobileAiCheck)}`);
    }
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);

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
      const dirSample = layoutMatrix.find((m) => m.viewport === 'Desktop' && m.route === '/directory/');
      const homeSummary = homeMeasurements.map((h) => ({
        bp: h.label,
        heroH: h.heroHeight,
        main: h.mainWidth,
        right: h.rightWidth,
        wrap: h.wrapWidth,
        brandCols: h.brandRow1Count,
        brandW: h.brandCardWidth,
        scrollW: h.scrollWidth
      }));
      console.log(
        `[verify:browser] 无头 Chromium 终检全部通过！已实测 ${viewports.length} 档视口 × ${keyRoutes.length} 个核心页面 = ${checkedCount} 次页面渲染 + 首页 7 档分辨率（1920/1600/1440/1366/1024/768/390）+ 8 项顶部导航 HTTP 200 + 9 路实点跳转与 SEO/GEO 校验（0 横向滚动条、0 图片破损、0 按钮重叠、0 文字截断、0 JS 错误）；内页侧栏=${dirSample.sidebarBg}、背景=${layoutMatrix[0].bodyBg}、内页正文区宽=${desktopSample.primaryWidth}px（右侧栏起始 x=${desktopSample.railLeft}px）；首页 7 档实测=${JSON.stringify(homeSummary)}；页面对称居中、平板右栏下置双列、手机折叠与历史前进后退全部通过。`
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
