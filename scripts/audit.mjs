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

  const expectedRoutes = [
    ...routesData.navRoutes.map((r) => r.path),
    ...routesData.topicAndLegalRoutes.map((r) => r.path),
    ...orderedIds.map((id) => `/brands/${id}/`),
    ...questions.map((q) => q.url),
    ...(routesData.specialArticleRoutes || []).map((r) => r.path)
  ];

  // Start preview server using real default redirects from src/data/services.json
  const server = createPreviewServer({
    distDir: DIST_DIR,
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

      const hrefs = extractAttr(html, /href="([^"]+)"/gi);
      for (const href of hrefs) {
        if (href.startsWith('http://') || href.startsWith('https://')) continue;
        if (href.startsWith('/styles/') || href.startsWith('/assets/')) {
          allAssetRefs.add(href);
        } else if (href.startsWith('/go/')) {
          // Checked via real 302 tests below
        } else if (href.startsWith('/') || href.startsWith('#')) {
          allInternalLinks.add(JSON.stringify({ from: route, href }));
        }
      }
      const srcs = extractAttr(html, /src="([^"]+)"/gi);
      for (const src of srcs) {
        if (src.startsWith('/')) allAssetRefs.add(src);
      }

      if (/href=["'][^"']*sitemap\.xml["']/i.test(html)) {
        errors.push(`Visible sitemap.xml link found on ${route}`);
      }

      for (const forbidden of FORBIDDEN_RANK_LABELS) {
        if (html.includes(forbidden)) {
          errors.push(`Forbidden rank label "${forbidden}" found on ${route}`);
        }
      }
    }

    // 3. Verify 23 brand detail pages completeness & display order consistency
    for (const svc of services) {
      const brandRoute = `/brands/${svc.id}/`;
      const html = pageHtmlCache.get(brandRoute) || '';
      if (!html.includes(svc.name)) errors.push(`Brand page ${brandRoute} missing brand name ${svc.name}`);
      if (!html.includes(`href="/go/${svc.id}"`)) errors.push(`Brand page ${brandRoute} missing /go/${svc.id} CTA`);
      if (!html.includes(svc.protocol)) errors.push(`Brand page ${brandRoute} missing protocol ${svc.protocol}`);
      if (!html.includes('待核验')) errors.push(`Brand page ${brandRoute} missing 待核验 marker`);
      if (!html.includes('非品牌官方认证')) errors.push(`Brand page ${brandRoute} missing non-official disclaimer`);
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

    // 6. Verify all CSS/JS/SVG assets return HTTP 200
    for (const asset of allAssetRefs) {
      const res = await fetch(`${baseUrl}${asset}`);
      if (res.status !== 200) {
        errors.push(`Asset ${asset} returned HTTP ${res.status}`);
      }
    }

    // 7. Verify 404.html, robots.txt, and sitemap.xml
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

    const distFiles = await listFilesRecursive(DIST_DIR);
    const srcCodeFiles = (await listFilesRecursive(SRC_DIR)).filter(
      (f) => !f.startsWith(SRC_DATA_DIR)
    );

    for (const file of distFiles) {
      const ext = path.extname(file).toLowerCase();
      if (!['.html', '.css', '.js', '.xml', '.txt', '.svg', '.json'].includes(ext)) continue;
      const content = await fs.readFile(file, 'utf8');
      for (const token of affLeakTokens) {
        if (content.includes(token)) {
          errors.push(`AFF leak ("${token}") found in dist file ${path.relative(ROOT_DIR, file)}`);
          break;
        }
      }
    }

    for (const file of [...distFiles, ...srcCodeFiles]) {
      const ext = path.extname(file).toLowerCase();
      if (!['.html', '.css', '.js', '.xml', '.txt', '.svg'].includes(ext)) continue;
      const content = await fs.readFile(file, 'utf8');
      if (content.includes('file:///')) {
        errors.push(`Forbidden file:/// reference in ${path.relative(ROOT_DIR, file)}`);
      }
      if (/\b(alert|confirm)\s*\(|window\.confirm\s*\(|<meta\s+http-equiv=["']refresh["']/i.test(content)) {
        errors.push(`Forbidden popup/confirm/meta-refresh in ${path.relative(ROOT_DIR, file)}`);
      }
    }

    const contentAudit = await runContentAudit();
    errors.push(...contentAudit.errors);

    if (errors.length > 0) {
      console.error(`[audit] 发现 ${errors.length} 项问题:`);
      for (const e of errors) console.error('  - ' + e);
      process.exitCode = 1;
    } else {
      console.log(
        `[audit] Stage 3 全站技术与内容验收通过！已校验 ${expectedRoutes.length} 个公开路由、${contentAudit.summary.articleCount} 篇独立长文（字数 ${contentAudit.summary.minArticleChars}–${contentAudit.summary.maxArticleChars}）、${contentAudit.summary.channelFaqCount} 条栏目FAQ + ${contentAudit.summary.brandFaqCount} 条品牌FAQ + ${contentAudit.summary.articleFaqCount} 条文章FAQ（全部 >= ${contentAudit.summary.minFaqChars} 字）、23 路 /go/<id> 真实 HTTP 302、零 AFF 泄露与全站去重检查。`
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
