import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPreviewServer, loadDefaultRedirects } from '../server/preview-server.mjs';
import { runContentAudit } from './audit-content.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const SRC_DATA_DIR = path.join(ROOT_DIR, 'src', 'data');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const SRC_DIR = path.join(ROOT_DIR, 'src');

const FORBIDDEN_RANK_LABELS = [
  '固定第1名',
  '固定第2名',
  '固定第7名',
  '固定席位',
  '第3—6名固定池',
  '年度主推席位',
  '永久主推'
];

const OLD_BLUE_THEME_TOKENS = ['#1D4ED8', '#0F1D3A', '#172A4F', '--brand-cobalt'];

function extractJsonLdTypes(html, route, errors) {
  const types = [];
  const regex = /<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = regex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1]);
      if (parsed && parsed['@type']) types.push(parsed['@type']);
    } catch (err) {
      errors.push(`Invalid JSON-LD on ${route}: ${err.message}`);
    }
  }
  return types;
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function listFilesRecursive(dir) {
  const results = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await listFilesRecursive(full)));
    } else {
      results.push(full);
    }
  }
  return results;
}

function extractAttr(html, regex) {
  const matches = [];
  let m;
  while ((m = regex.exec(html)) !== null) {
    matches.push(m[1]);
  }
  return matches;
}

function extractOrderOfBrandCards(html) {
  const regex = /data-brand-id="([^"]+)"/g;
  const ids = [];
  let m;
  while ((m = regex.exec(html)) !== null) {
    ids.push(m[1]);
  }
  return ids;
}

function extractRankingRowOrder(html) {
  const regex = /<td><a href="\/brands\/([^/]+)\/"><strong>/g;
  const ids = [];
  let m;
  while ((m = regex.exec(html)) !== null) {
    ids.push(m[1]);
  }
  return ids;
}

async function runAudit() {
  const errors = [];
  const routesData = await readJson(path.join(DATA_DIR, 'routes.json'));
  const questions = await readJson(path.join(DATA_DIR, 'questions.json'));
  const keywordsDoc = await readJson(path.join(DATA_DIR, 'keywords.json'));
  const services = await readJson(path.join(SRC_DATA_DIR, 'services.json'));
  const displayOrderDoc = await readJson(path.join(SRC_DATA_DIR, 'display-order.json'));

  // 1. Validate 23 brands & display-order slot constraints
  if (!Array.isArray(services) || services.length !== 23) {
    errors.push(`services.json expected 23 items, got ${services?.length}`);
  }
  const serviceIds = services.map((s) => s.id);
  const serviceIdSet = new Set(serviceIds);
  if (serviceIdSet.size !== 23) {
    errors.push(`services.json contains duplicate IDs (unique=${serviceIdSet.size})`);
  }
  if (!serviceIdSet.has('guangnianti') || !serviceIdSet.has('yinxingren')) {
    errors.push('Missing guangnianti or yinxingren in services.json');
  }

  const orderedIds = (displayOrderDoc.order || []).map((o) => o.id);
  if (orderedIds.length !== 23 || new Set(orderedIds).size !== 23) {
    errors.push('display-order.json does not contain 23 unique IDs');
  } else {
    if (orderedIds[0] !== 'shandianshu') errors.push(`Display slot #1 must be shandianshu, got ${orderedIds[0]}`);
    if (orderedIds[1] !== 'dalaoyun') errors.push(`Display slot #2 must be dalaoyun, got ${orderedIds[1]}`);
    const pool3to6 = new Set(orderedIds.slice(2, 6));
    const expected3to6 = new Set(['liulianyun', 'huanqiuti', 'shenxing', 'yunjiexian']);
    for (const id of expected3to6) {
      if (!pool3to6.has(id)) errors.push(`Display slots #3-#6 missing ${id}`);
    }
    if (orderedIds[6] !== 'jilianyun') errors.push(`Display slot #7 must be jilianyun, got ${orderedIds[6]}`);
    if (!orderedIds.includes('guangnianti') || !orderedIds.includes('yinxingren')) {
      errors.push('display-order.json missing guangnianti or yinxingren');
    }
  }

  const techArticleRouteSet = new Set((routesData.techArticleRoutes || []).map((r) => r.path));
  const expectedRoutes = [
    ...routesData.navRoutes.map((r) => r.path),
    ...routesData.topicAndLegalRoutes.map((r) => r.path),
    ...(routesData.aiCategoryRoutes || []).map((r) => r.path),
    ...(routesData.aiArticleRoutes || []).map((r) => r.path),
    ...orderedIds.map((id) => `/brands/${id}/`),
    ...questions.map((q) => q.url),
    ...(routesData.specialArticleRoutes || []).map((r) => r.path),
    ...(routesData.techArticleRoutes || []).map((r) => r.path)
  ];

  // Start preview server directly from ROOT_DIR using real redirects from src/data/services.json
  const server = createPreviewServer({
    distDir: ROOT_DIR,
    redirectsMap: loadDefaultRedirects()
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const seenTitles = new Map();
    const seenDescriptions = new Map();
    const seenCanonicals = new Map();
    const pageHtmlCache = new Map();
    const allAssetRefs = new Set();
    const allInternalLinks = new Set();

    // 2. Check all 74 expected HTML routes return HTTP 200 (plus non-trailing-slash variants)
    for (const route of expectedRoutes) {
      const res = await fetch(`${baseUrl}${route}`);
      if (res.status !== 200) {
        errors.push(`Route ${route} returned HTTP ${res.status} (expected 200)`);
        continue;
      }
      const html = await res.text();
      pageHtmlCache.set(route, html);

      if (route !== '/' && route.endsWith('/')) {
        const noSlash = route.slice(0, -1);
        const resNoSlash = await fetch(`${baseUrl}${noSlash}`);
        if (resNoSlash.status !== 200) {
          errors.push(`Route without trailing slash ${noSlash} returned HTTP ${resNoSlash.status}`);
        }
      }

      const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
      const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]+)"/i);
      const canonMatch = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"/i);

      if (!titleMatch) {
        errors.push(`Missing <title> on ${route}`);
      } else {
        const t = titleMatch[1].trim();
        if (seenTitles.has(t)) {
          errors.push(`Duplicate <title> "${t}" on ${route} and ${seenTitles.get(t)}`);
        } else {
          seenTitles.set(t, route);
        }
      }

      if (!descMatch) {
        errors.push(`Missing meta description on ${route}`);
      } else {
        const d = descMatch[1].trim();
        if (seenDescriptions.has(d)) {
          errors.push(`Duplicate meta description on ${route} and ${seenDescriptions.get(d)}`);
        } else {
          seenDescriptions.set(d, route);
        }
      }

      if (!canonMatch) {
        errors.push(`Missing canonical link on ${route}`);
      } else {
        const c = canonMatch[1].trim();
        if (seenCanonicals.has(c)) {
          errors.push(`Duplicate canonical "${c}" on ${route} and ${seenCanonicals.get(c)}`);
        } else {
          seenCanonicals.set(c, route);
        }
      }

      const pageBase = `https://jichangjingxuan.homes${route}`;
      const hrefs = extractAttr(html, /href="([^"]+)"/gi);
      for (const href of hrefs) {
        if (href.startsWith('http://') || href.startsWith('https://')) continue;
        if (href.startsWith('/go/')) {
          // Checked via real 302 tests below
        } else if (href.startsWith('/') || href.startsWith('#')) {
          allInternalLinks.add(JSON.stringify({ from: route, href }));
        } else {
          const resolvedAsset = new URL(href, pageBase).pathname;
          allAssetRefs.add(resolvedAsset);
        }
      }
      const srcs = extractAttr(html, /src="([^"]+)"/gi);
      for (const src of srcs) {
        if (src.startsWith('http://') || src.startsWith('https://')) continue;
        const resolvedSrc = src.startsWith('/') ? src : new URL(src, pageBase).pathname;
        allAssetRefs.add(resolvedSrc);
      }

      if (/href=["'][^"']*sitemap\.xml["']/i.test(html)) {
        errors.push(`Visible sitemap.xml link found on ${route}`);
      }

      for (const forbidden of FORBIDDEN_RANK_LABELS) {
        if (html.includes(forbidden)) {
          errors.push(`Forbidden rank label "${forbidden}" found on ${route}`);
        }
      }

      // Stage 4 checks on every HTML route
      const h1Matches = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi) || [];
      if (h1Matches.length !== 1) {
        errors.push(`Expected exactly 1 <h1> on ${route}, got ${h1Matches.length}`);
      }

      const imgTags = html.match(/<img\b[^>]*>/gi) || [];
      for (const tag of imgTags) {
        const altMatch = tag.match(/\balt="([^"]*)"/i);
        const widthMatch = tag.match(/\bwidth="(\d+)"/i);
        const heightMatch = tag.match(/\bheight="(\d+)"/i);
        if (!altMatch || !altMatch[1].trim()) {
          errors.push(`<img> missing non-empty alt attribute on ${route}: ${tag}`);
        }
        if (!widthMatch || !heightMatch) {
          errors.push(`<img> missing explicit width/height attributes on ${route}: ${tag}`);
        }
      }

      const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
      const mainPlainLen = (mainMatch ? mainMatch[1] : '')
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, '').length;
      if (mainPlainLen < 500) {
        errors.push(`Thin/incomplete page content on ${route}: <main> has only ${mainPlainLen} non-whitespace chars (< 500)`);
      }

      const headings = html.match(/<(?:title|h1|h2|h3)\b[^>]*>([\s\S]*?)<\/(?:title|h1|h2|h3)>/gi) || [];
      for (const h of headings) {
        const inner = h.replace(/<[^>]+>/g, '');
        if (/\b(?:SEO|GEO)\b/i.test(inner)) {
          errors.push(`Visible heading/title contains SEO/GEO label on ${route}: "${inner}"`);
        }
      }

      if (/\bStage\s+[1-4]\b/.test(html)) {
        errors.push(`Internal "Stage N" label leaked into HTML on ${route}`);
      }

      if (
        !html.includes('editorial@jichangjingxuan.homes') ||
        !html.includes('/about/#standards') ||
        !html.includes('/about/#contact') ||
        !html.includes('/legal/disclosure/') ||
        !html.includes('/legal/privacy/') ||
        !html.includes('/legal/disclaimer/')
      ) {
        errors.push(`Incomplete footer brand/contact/legal links on ${route}`);
      }

      const ldTypes = extractJsonLdTypes(html, route, errors);
      if (route === '/') {
        for (const reqType of ['WebSite', 'Organization', 'FAQPage']) {
          if (!ldTypes.includes(reqType)) {
            errors.push(`Homepage missing ${reqType} JSON-LD`);
          }
        }
        for (const badWord of ['TODO', 'TBD', 'Lorem', '阅读量', '浏览量', '占位文字']) {
          if (html.includes(badWord)) {
            errors.push(`Homepage contains forbidden placeholder/fake metric "${badWord}"`);
          }
        }
        if (html.includes('home-left-column') || !html.includes('class="home-topbar"')) {
          errors.push('Homepage must use the top horizontal nav + two-column layout without home-left-column');
        }
        const topNavLinks = html.match(/class="home-topnav-link[^"]*"/g) || [];
        if (topNavLinks.length !== 8) {
          errors.push(`Homepage expected 8 top navigation links, got ${topNavLinks.length}`);
        }
        const railSections = html.match(/<section class="rail-section"[\s\S]*?<\/section>/gi) || [];
        if (railSections.length !== 5) {
          errors.push(`Homepage expected 5 right-rail sections, got ${railSections.length}`);
        } else {
          for (const requiredId of ['rail-toc', 'rail-brands-quick', 'rail-hot-topics', 'rail-latest-articles', 'rail-faq-quick']) {
            if (!html.includes(`id="${requiredId}"`)) {
              errors.push(`Homepage missing required right-rail section #${requiredId}`);
            }
          }
          for (const rs of railSections) {
            const plain = rs.replace(/<[^>]+>/g, ' ').replace(/\s+/g, '').trim();
            if (!rs.includes('href="') || plain.length < 20) {
              errors.push(`Empty or linkless right-rail section detected on Homepage`);
            }
          }
        }
        const homeQuestionCards = html.match(/class="question-card"/g) || [];
        const homeSubsections = html.match(/class="subsection-item"/g) || [];
        const homeBrandCards = html.match(/class="brand-card"/g) || [];
        if (homeQuestionCards.length !== 20 || homeSubsections.length !== 60 || homeBrandCards.length !== 23) {
          errors.push(
            `Homepage content block count mismatch: questions=${homeQuestionCards.length} (exp 20), subsections=${homeSubsections.length} (exp 60), brands=${homeBrandCards.length} (exp 23)`
          );
        }
      } else if (route.startsWith('/benchmarks/') || route.startsWith('/articles/') || techArticleRouteSet.has(route)) {
        if (route !== '/articles/') {
          for (const reqType of ['Article', 'BreadcrumbList', 'FAQPage']) {
            if (!ldTypes.includes(reqType)) {
              errors.push(`Article ${route} missing ${reqType} JSON-LD`);
            }
          }
        } else if (!ldTypes.includes('BreadcrumbList')) {
          errors.push(`Route ${route} missing BreadcrumbList JSON-LD`);
        }
      } else if (!ldTypes.includes('BreadcrumbList')) {
        errors.push(`Route ${route} missing BreadcrumbList JSON-LD`);
      }
    }

    // 2.5 Verify 47 contextual right rail pages
    const rightRailRoutes = [
      '/budget-tiers/',
      '/clients/',
      '/clients/windows/',
      '/clients/macos/',
      '/clients/linux/',
      '/clients/ios/',
      '/clients/android/',
      '/clients/ipados/',
      '/tech-lab/',
      '/tech-lab/iepl/',
      '/tech-lab/iplc/',
      '/tech-lab/vless-reality/',
      '/tech-lab/speed-stability/',
      '/tools/diagnostics/',
      '/ai-directory/',
      ...(routesData.aiCategoryRoutes || []).map((r) => r.path),
      ...(routesData.aiArticleRoutes || []).map((r) => r.path),
      ...questions.map((q) => q.url),
      ...(routesData.specialArticleRoutes || []).map((r) => r.path),
      ...(routesData.techArticleRoutes || []).map((r) => r.path)
    ];
    for (const r of rightRailRoutes) {
      const html = pageHtmlCache.get(r) || '';
      if (
        !html.includes('class="context-rail"') ||
        !html.includes('本页目录') ||
        !html.includes('常见故障速查') ||
        !html.includes('<ul class="rail-list">')
      ) {
        errors.push(`Missing or incomplete contextual right rail on ${r}`);
      }
    }

    // 3. Verify 23 brand detail pages completeness, price/coupon/order/protocol & display order consistency
    const orderById = new Map((displayOrderDoc.order || []).map((o) => [o.id, o.displayCode || String(o.displayOrder).padStart(2, '0')]));
    for (const svc of services) {
      const brandRoute = `/brands/${svc.id}/`;
      const html = pageHtmlCache.get(brandRoute) || '';
      const expectedCode = orderById.get(svc.id);
      if (!html.includes(svc.name)) errors.push(`Brand page ${brandRoute} missing brand name ${svc.name}`);
      if (!html.includes(`¥${svc.price}`)) errors.push(`Brand page ${brandRoute} missing price ¥${svc.price}`);
      if (svc.coupon && !html.includes(svc.coupon)) errors.push(`Brand page ${brandRoute} missing coupon ${svc.coupon}`);
      if (svc.route && !html.includes(svc.route)) errors.push(`Brand page ${brandRoute} missing route ${svc.route}`);
      if (expectedCode && !html.includes(`#${expectedCode}`)) errors.push(`Brand page ${brandRoute} missing displayCode #${expectedCode}`);
      if (!html.includes(`href="/go/${svc.id}"`)) errors.push(`Brand page ${brandRoute} missing /go/${svc.id} CTA`);
      if (!html.includes(svc.protocol)) errors.push(`Brand page ${brandRoute} missing protocol ${svc.protocol}`);
      if (!html.includes('待核验')) errors.push(`Brand page ${brandRoute} missing 待核验 marker`);
      if (!html.includes('非品牌官方认证')) errors.push(`Brand page ${brandRoute} missing non-official disclaimer`);
    }

    // 3.5 Verify tier-1 and tier-2 keyword matrix coverage on built target routes
    for (const kw of [...(keywordsDoc.levels?.tier1_head || []), ...(keywordsDoc.levels?.tier2_category || [])]) {
      const targetHtml = pageHtmlCache.get(kw.targetUrl) || '';
      if (!targetHtml.includes(kw.keyword)) {
        errors.push(`Keyword "${kw.keyword}" not found on targetUrl ${kw.targetUrl}`);
      }
    }

    const homeOrder = extractOrderOfBrandCards(pageHtmlCache.get('/') || '');
    if (JSON.stringify(homeOrder) !== JSON.stringify(orderedIds)) {
      errors.push(`Homepage brand order mismatch against display-order.json`);
    }
    const dirOrder = extractOrderOfBrandCards(pageHtmlCache.get('/directory/') || '');
    if (JSON.stringify(dirOrder) !== JSON.stringify(orderedIds)) {
      errors.push(`/directory/ brand order mismatch against display-order.json`);
    }
    const rankOrder = extractRankingRowOrder(pageHtmlCache.get('/rankings/') || '');
    if (JSON.stringify(rankOrder) !== JSON.stringify(orderedIds)) {
      errors.push(`/rankings/ table order mismatch against display-order.json`);
    }

    // 3.8 Verify AI Directory & 11 standalone AI category pages
    const aiHubHtml = pageHtmlCache.get('/ai-directory/') || '';
    if (!aiHubHtml.includes('id="aiCategoryBar"') || !aiHubHtml.includes('id="aiSpotlightPanel"') || !aiHubHtml.includes('js/ai-directory.js')) {
      errors.push('/ai-directory/ missing interactive category bar, spotlight panel, or ai-directory.js');
    }
    for (const aiCat of routesData.aiCategoryRoutes || []) {
      const catHtml = pageHtmlCache.get(aiCat.path) || '';
      if (!catHtml.includes('href="/ai-directory/"')) {
        errors.push(`AI category page ${aiCat.path} missing return-to-hub link /ai-directory/`);
      }
      if (!catHtml.includes('id="tool-articles"') || !catHtml.includes('id="page-faq"')) {
        errors.push(`AI category page ${aiCat.path} missing article directory or FAQ section`);
      }
    }

    // 4. Verify homepage 20 questions x 3 subsections = 60 subsections
    const homeHtml = pageHtmlCache.get('/') || '';
    for (const q of questions) {
      if (!homeHtml.includes(`id="${q.id}"`) || !homeHtml.includes(q.url)) {
        errors.push(`Homepage missing core question ${q.id} (${q.url})`);
      }
      for (const sub of q.subsections) {
        if (!homeHtml.includes(sub.heading)) {
          errors.push(`Homepage missing subsection "${sub.heading}" for ${q.id}`);
        }
      }
    }

    // 5. Verify all internal href targets and #anchors
    for (const item of allInternalLinks) {
      const { from, href } = JSON.parse(item);
      if (href === '#main-content') continue;
      const [rawPath, hash] = href.split('#');
      const targetPath = rawPath || from;

      let targetHtml = pageHtmlCache.get(targetPath);
      if (!targetHtml) {
        const res = await fetch(`${baseUrl}${targetPath}`);
        if (res.status !== 200) {
          errors.push(`Broken internal link from ${from} -> ${href} (HTTP ${res.status})`);
          continue;
        }
        targetHtml = await res.text();
        pageHtmlCache.set(targetPath, targetHtml);
      }
      if (hash && !targetHtml.includes(`id="${hash}"`)) {
        errors.push(`Broken anchor #${hash} referenced from ${from} -> ${href}`);
      }
    }

    // 6. Verify all CSS/JS/SVG assets return HTTP 200 and brand SVGs contain brand wordmark
    for (const asset of [...allAssetRefs, '/assets/logo.svg', '/assets/logo-light.svg', '/assets/favicon.svg']) {
      const res = await fetch(`${baseUrl}${asset}`);
      if (res.status !== 200) {
        errors.push(`Asset ${asset} returned HTTP ${res.status}`);
      } else if (asset === '/assets/logo.svg' || asset === '/assets/logo-light.svg') {
        const svg = await res.text();
        if (!svg.includes('机场精选评测网')) {
          errors.push(`Brand SVG ${asset} missing wordmark 机场精选评测网`);
        }
      }
    }

    // 7. Verify 404.html, robots.txt, sitemap.xml, _redirects & live 301 aliases
    const notFoundRes = await fetch(`${baseUrl}/non-existent-route-check/`);
    if (notFoundRes.status !== 404) {
      errors.push(`Non-existent route returned HTTP ${notFoundRes.status} instead of 404`);
    }

    const robotsRes = await fetch(`${baseUrl}/robots.txt`);
    const robotsText = await robotsRes.text();
    if (robotsRes.status !== 200 || !robotsText.includes('Disallow: /go/')) {
      errors.push('robots.txt missing or missing Disallow: /go/');
    }

    const sitemapRes = await fetch(`${baseUrl}/sitemap.xml`);
    const sitemapText = await sitemapRes.text();
    if (sitemapRes.status !== 200) {
      errors.push(`sitemap.xml returned HTTP ${sitemapRes.status}`);
    } else {
      for (const route of expectedRoutes) {
        if (!sitemapText.includes(`https://jichangjingxuan.homes${route}`)) {
          errors.push(`sitemap.xml missing route ${route}`);
        }
      }
      if (sitemapText.includes('/go/')) {
        errors.push('sitemap.xml must not contain /go/ routes');
      }
    }

    const redirectsFile = await fs.readFile(path.join(DIST_DIR, '_redirects'), 'utf8');
    if (!redirectsFile.includes(' 301') || redirectsFile.includes('/go/')) {
      errors.push('dist/_redirects missing 301 rules or erroneously touches /go/');
    }

    const alias301Cases = [
      ['/index.html', '/'],
      ['/home', '/'],
      ['/brands', '/directory/'],
      ['/blog', '/articles/'],
      ['/tutorials', '/clients/'],
      ['/ai', '/ai-directory/'],
      ['/pricing', '/pricing-guide/'],
      ['/contact', '/about/#contact']
    ];
    for (const [srcPath, expectedLoc] of alias301Cases) {
      const aliasRes = await fetch(`${baseUrl}${srcPath}`, { redirect: 'manual' });
      if (aliasRes.status !== 301 || aliasRes.headers.get('location') !== expectedLoc) {
        errors.push(`301 alias ${srcPath} returned ${aliasRes.status} -> ${aliasRes.headers.get('location')} (expected 301 -> ${expectedLoc})`);
      }
    }

    // 8. Verify ALL 23 /go/<id> endpoints return real HTTP 302 with exact original URL & security headers
    for (const svc of services) {
      const goRes = await fetch(`${baseUrl}/go/${svc.id}`, { redirect: 'manual' });
      if (goRes.status !== 302) {
        errors.push(`/go/${svc.id} returned HTTP ${goRes.status} (expected 302)`);
        continue;
      }
      const loc = goRes.headers.get('location') || '';
      if (loc !== svc.url) {
        errors.push(`/go/${svc.id} Location mismatch: expected "${svc.url}", got "${loc}"`);
      }
      const hashCodeMatch = svc.url.match(/code=([A-Za-z0-9]+)/);
      if (!hashCodeMatch) {
        errors.push(`Brand ${svc.id} missing code= parameter in services.json URL`);
      } else if (!loc.includes(hashCodeMatch[1])) {
        errors.push(`/go/${svc.id} lost invite code ${hashCodeMatch[1]} in Location: ${loc}`);
      }
      if (loc.startsWith(baseUrl) || loc.includes('/go/')) {
        errors.push(`/go/${svc.id} redirect loop detected: ${loc}`);
      }
      if (goRes.headers.get('referrer-policy') !== 'no-referrer') {
        errors.push(`/go/${svc.id} missing Referrer-Policy: no-referrer`);
      }
      if (!(goRes.headers.get('cache-control') || '').includes('no-store')) {
        errors.push(`/go/${svc.id} missing Cache-Control: no-store`);
      }
      if (goRes.headers.get('x-robots-tag') !== 'noindex, nofollow') {
        errors.push(`/go/${svc.id} missing X-Robots-Tag: noindex, nofollow`);
      }
    }

    // 9. Scan dist/ for ZERO AFF URL / invite code leakage, ZERO file:///, ZERO alert/confirm
    const affLeakTokens = [];
    for (const svc of services) {
      affLeakTokens.push(svc.url);
      const parsed = new URL(svc.url);
      affLeakTokens.push(parsed.hostname);
      const hashCodeMatch = svc.url.match(/code=([A-Za-z0-9]+)/);
      if (hashCodeMatch) affLeakTokens.push(hashCodeMatch[1]);
    }

    const rootSyncFiles = ['index.html', '404.html', 'robots.txt', 'sitemap.xml', '_redirects'];
    for (const fName of rootSyncFiles) {
      const rootBody = await fs.readFile(path.join(ROOT_DIR, fName), 'utf8');
      const distBody = await fs.readFile(path.join(DIST_DIR, fName), 'utf8');
      if (rootBody !== distBody) {
        errors.push(`Root file ${fName} is out of sync with dist/${fName}`);
      }
    }

    for (const jsAsset of ['/js/nav.js', '/js/filter.js']) {
      const jsRes = await fetch(`${baseUrl}${jsAsset}`);
      if (jsRes.status !== 200) {
        errors.push(`Root JS asset ${jsAsset} returned HTTP ${jsRes.status}`);
      }
    }

    const blockedPaths = [
      '/src/data/services.json',
      '/scripts/build.mjs',
      '/server/preview-server.mjs',
      '/server/offline-go-map.js',
      '/data/site.json',
      '/package.json',
      '/.gitignore'
    ];
    for (const bPath of blockedPaths) {
      const bRes = await fetch(`${baseUrl}${bPath}`);
      if (bRes.status !== 404) {
        errors.push(`Internal path ${bPath} exposed with HTTP ${bRes.status} (expected 404)`);
      }
    }

    const distFiles = await listFilesRecursive(DIST_DIR);
    const rootPublishedDirs = [
      'about',
      'ai-directory',
      'articles',
      'assets',
      'benchmarks',
      'brands',
      'budget-tiers',
      'clients',
      'directory',
      'faq',
      'featured',
      'js',
      'legal',
      'pricing-guide',
      'rankings',
      'reviews',
      'styles',
      'tech-lab',
      'tools'
    ];
    const rootPublishedFiles = [
      ...rootSyncFiles.map((f) => path.join(ROOT_DIR, f)),
      ...(
        await Promise.all(
          rootPublishedDirs.map((d) => listFilesRecursive(path.join(ROOT_DIR, d)))
        )
      ).flat()
    ];
    const srcCodeFiles = (await listFilesRecursive(SRC_DIR)).filter(
      (f) => !f.startsWith(SRC_DATA_DIR)
    );

    for (const file of [...distFiles, ...rootPublishedFiles]) {
      const ext = path.extname(file).toLowerCase();
      if (!['.html', '.css', '.js', '.xml', '.txt', '.svg', '.json'].includes(ext)) continue;
      const content = await fs.readFile(file, 'utf8');
      for (const token of affLeakTokens) {
        if (content.includes(token)) {
          errors.push(`AFF leak ("${token}") found in published file ${path.relative(ROOT_DIR, file)}`);
          break;
        }
      }
      if (ext === '.css' || ext === '.svg') {
        for (const oldToken of OLD_BLUE_THEME_TOKENS) {
          if (content.includes(oldToken)) {
            errors.push(`Legacy blue token "${oldToken}" found in ${path.relative(ROOT_DIR, file)}`);
          }
        }
      }
    }

    for (const file of [...distFiles, ...rootPublishedFiles, ...srcCodeFiles]) {
      const ext = path.extname(file).toLowerCase();
      if (!['.html', '.css', '.js', '.xml', '.txt', '.svg'].includes(ext)) continue;
      const content = await fs.readFile(file, 'utf8');
      if (content.includes('file:///')) {
        errors.push(`Forbidden file:/// reference in ${path.relative(ROOT_DIR, file)}`);
      }
      if (/\b(alert|confirm)\s*\(|window\.confirm\s*\(|<meta\s+http-equiv=["']refresh["']/i.test(content)) {
        errors.push(`Forbidden popup/confirm/meta-refresh in ${path.relative(ROOT_DIR, file)}`);
      }
      if (/jxOfflineNotice|showOfflineNotice|暂不支持服务端 302|离线双击模式暂不支持/.test(content)) {
        errors.push(`Forbidden offline redirect blocking notice in ${path.relative(ROOT_DIR, file)}`);
      }
    }

    // 10. Verify local-only server/offline-go-map.js contains exact 23 brand targets & invite codes
    try {
      const offlineRaw = await fs.readFile(path.join(ROOT_DIR, 'server', 'offline-go-map.js'), 'utf8');
      const mapMatch = offlineRaw.match(/__JX_OFFLINE_GO_MAP__\s*=\s*(\{[\s\S]*?\});/);
      if (!mapMatch) {
        errors.push('server/offline-go-map.js missing __JX_OFFLINE_GO_MAP__ payload');
      } else {
        const offlineMap = JSON.parse(mapMatch[1]);
        for (const svc of services) {
          if (offlineMap[svc.id] !== svc.url) {
            errors.push(`Offline go map mismatch for ${svc.id}: expected "${svc.url}", got "${offlineMap[svc.id]}"`);
          }
        }
      }
    } catch (err) {
      errors.push(`Unable to read server/offline-go-map.js: ${err.message}`);
    }

    const contentAudit = await runContentAudit();
    errors.push(...contentAudit.errors);

    if (errors.length > 0) {
      console.error(`[audit] 发现 ${errors.length} 项问题:`);
      for (const e of errors) console.error('  - ' + e);
      process.exitCode = 1;
    } else {
      console.log(
        `[audit] Stage 5 全站终检通过！已校验 ${expectedRoutes.length} 个公开路由（正文 >= 500 字、图片带宽高/alt、JSON-LD 可解析）、${rightRailRoutes.length} 页上下文右侧栏、8 组 301 规范别名、关键词矩阵与 23 家品牌数据/302 邀请码、${contentAudit.summary.articleCount} 篇独立长文（${contentAudit.summary.minArticleChars}–${contentAudit.summary.maxArticleChars} 字）、${contentAudit.summary.totalFaqCount} 条 FAQ（最短 ${contentAudit.summary.minFaqChars} 字）与零 AFF 泄露。`
      );
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

runAudit().catch((err) => {
  console.error('[audit] 执行异常:', err);
  process.exit(1);
});
