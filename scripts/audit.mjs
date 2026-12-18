import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPreviewServer } from '../server/preview-server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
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

async function runAudit() {
  const errors = [];
  const routesData = await readJson(path.join(DATA_DIR, 'routes.json'));
  const questions = await readJson(path.join(DATA_DIR, 'questions.json'));

  const expectedRoutes = [
    ...routesData.navRoutes.map((r) => r.path),
    ...routesData.topicAndLegalRoutes.map((r) => r.path),
    ...questions.map((q) => q.url)
  ];

  // Start preview server with an in-memory 302 test fixture for /go/shandianshu
  const server = createPreviewServer({
    distDir: DIST_DIR,
    redirectsMap: {
      shandianshu: {
        target: 'https://fixture-partner.example/register?code=STAGE1FIXTURE',
        status: 'fixture_test'
      }
    }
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

    // 1. Check all 51 expected HTML routes return HTTP 200 (plus non-trailing-slash variants)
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

      // Check Title, Description, Canonical uniqueness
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

      // Collect links & assets
      const hrefs = extractAttr(html, /href="([^"]+)"/gi);
      for (const href of hrefs) {
        if (href.startsWith('http://') || href.startsWith('https://')) continue;
        if (href.startsWith('/styles/') || href.startsWith('/assets/')) {
          allAssetRefs.add(href);
        } else if (href.startsWith('/go/')) {
          // Verified separately below
        } else if (href.startsWith('/') || href.startsWith('#')) {
          allInternalLinks.add(JSON.stringify({ from: route, href }));
        }
      }
      const srcs = extractAttr(html, /src="([^"]+)"/gi);
      for (const src of srcs) {
        if (src.startsWith('/')) allAssetRefs.add(src);
      }

      // Check zero visible sitemap links
      if (/href=["'][^"']*sitemap\.xml["']/i.test(html)) {
        errors.push(`Visible sitemap.xml link found on ${route}`);
      }

      // Check forbidden Rule 4 labels
      for (const forbidden of FORBIDDEN_RANK_LABELS) {
        if (html.includes(forbidden)) {
          errors.push(`Forbidden rank label "${forbidden}" found on ${route}`);
        }
      }
    }

    // 2. Verify homepage 20 questions x 3 subsections = 60 subsections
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

    // 3. Verify all internal href targets and #anchors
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

    // 4. Verify all CSS/JS/SVG assets return HTTP 200
    for (const asset of allAssetRefs) {
      const res = await fetch(`${baseUrl}${asset}`);
      if (res.status !== 200) {
        errors.push(`Asset ${asset} returned HTTP ${res.status}`);
      }
    }

    // 5. Verify 404.html behavior
    const notFoundRes = await fetch(`${baseUrl}/non-existent-route-check/`);
    if (notFoundRes.status !== 404) {
      errors.push(`Non-existent route returned HTTP ${notFoundRes.status} instead of 404`);
    }

    // 6. Verify robots.txt and sitemap.xml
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
      for (const q of questions) {
        if (!sitemapText.includes(`https://jichangjingxuan.homes${q.url}`)) {
          errors.push(`sitemap.xml missing benchmark URL ${q.url}`);
        }
      }
      if (sitemapText.includes('/go/')) {
        errors.push('sitemap.xml must not contain /go/ routes');
      }
    }

    // 7. Verify /go/shandianshu HTTP 302 + query param preservation + security headers + zero redirect loop
    const goRes = await fetch(`${baseUrl}/go/shandianshu?utm_source=stage1_audit`, {
      redirect: 'manual'
    });
    if (goRes.status !== 302) {
      errors.push(`/go/shandianshu returned HTTP ${goRes.status} (expected 302)`);
    } else {
      const loc = goRes.headers.get('location') || '';
      if (!loc.includes('code=STAGE1FIXTURE') || !loc.includes('utm_source=stage1_audit')) {
        errors.push(`/go/shandianshu Location did not preserve invite/query params: ${loc}`);
      }
      if (loc.startsWith(baseUrl) || loc.includes('/go/')) {
        errors.push(`/go/shandianshu potential redirect loop detected: ${loc}`);
      }
      if (goRes.headers.get('referrer-policy') !== 'no-referrer') {
        errors.push('/go/shandianshu missing Referrer-Policy: no-referrer');
      }
      if (!(goRes.headers.get('cache-control') || '').includes('no-store')) {
        errors.push('/go/shandianshu missing Cache-Control: no-store');
      }
      if (goRes.headers.get('x-robots-tag') !== 'noindex, nofollow') {
        errors.push('/go/shandianshu missing X-Robots-Tag: noindex, nofollow');
      }
    }

    // 8. Scan all dist/ and src/ files for file:/// and banned JS/meta patterns
    const distFiles = await listFilesRecursive(DIST_DIR);
    const srcFiles = await listFilesRecursive(SRC_DIR);
    for (const file of [...distFiles, ...srcFiles]) {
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

    if (errors.length > 0) {
      console.error(`[audit] 发现 ${errors.length} 项问题:`);
      for (const e of errors) console.error('  - ' + e);
      process.exitCode = 1;
    } else {
      console.log(
        `[audit] 全部验收通过！已校验 ${expectedRoutes.length} 个公开路由、${allAssetRefs.size} 个静态资源、${questions.length}×3 核心研究小节、SEO 唯一性、robots/sitemap 及 /go/shandianshu 服务端 302 规范。`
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
