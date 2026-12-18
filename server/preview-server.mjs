import http from 'node:http';
import fs from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

const SECURITY_NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow'
};

const CANONICAL_301_ALIASES = {
  '/index.html': '/',
  '/home': '/',
  '/home/': '/',
  '/brands': '/directory/',
  '/brands/': '/directory/',
  '/blog': '/articles/',
  '/blog/': '/articles/',
  '/tutorials': '/clients/',
  '/tutorials/': '/clients/',
  '/ai': '/ai-directory/',
  '/ai/': '/ai-directory/',
  '/pricing': '/pricing-guide/',
  '/pricing/': '/pricing-guide/',
  '/contact': '/about/#contact',
  '/contact/': '/about/#contact'
};

const BLOCKED_INTERNAL_PREFIXES = ['/src/', '/data/', '/scripts/', '/server/', '/docs/', '/dist/', '/node_modules/', '/.git/'];
const BLOCKED_INTERNAL_EXACT = new Set([
  '/src',
  '/data',
  '/scripts',
  '/server',
  '/docs',
  '/dist',
  '/node_modules',
  '/.git',
  '/package.json',
  '/.gitignore'
]);

export function loadDefaultRedirects() {
  const redirects = {};
  const servicesPath = path.join(ROOT_DIR, 'src', 'data', 'services.json');
  if (existsSync(servicesPath)) {
    try {
      const services = JSON.parse(readFileSync(servicesPath, 'utf8'));
      for (const svc of services) {
        if (svc?.id && svc?.url) {
          redirects[svc.id] = { target: svc.url, name: svc.name };
        }
      }
    } catch {
      // ignore invalid services.json
    }
  }

  const localPath = path.join(__dirname, 'redirects.local.json');
  if (existsSync(localPath)) {
    try {
      const localMap = JSON.parse(readFileSync(localPath, 'utf8'));
      delete localMap._notice;
      for (const [k, v] of Object.entries(localMap)) {
        if (v && v.target) {
          redirects[k] = v;
        }
      }
    } catch {
      // ignore invalid local override
    }
  }

  return redirects;
}

export function resolveRedirectUrl(targetUrl, requestSearchParams) {
  let hasExtraParams = false;
  for (const _ of requestSearchParams.entries()) {
    hasExtraParams = true;
    break;
  }
  if (!hasExtraParams) {
    return targetUrl;
  }

  const dest = new URL(targetUrl);
  for (const [key, value] of requestSearchParams.entries()) {
    if (!dest.searchParams.has(key)) {
      dest.searchParams.append(key, value);
    }
  }
  return dest.toString();
}

export function createPreviewServer({
  distDir = ROOT_DIR,
  redirectsMap = loadDefaultRedirects()
} = {}) {
  const resolvedDist = path.resolve(distDir);

  return http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = decodeURIComponent(reqUrl.pathname);

      // 1. Server-side 302 redirect endpoint (/go/<slug>)
      if (pathname.toLowerCase().startsWith('/go/')) {
        const slug = pathname.slice('/go/'.length).replace(/\/+$/, '').toLowerCase();
        const entry = slug ? redirectsMap[slug] : null;
        if (!entry) {
          res.writeHead(404, {
            'Content-Type': 'text/plain; charset=utf-8',
            ...SECURITY_NO_CACHE_HEADERS
          });
          res.end('Redirect slug not found');
          return;
        }
        if (!entry.target || !/^https?:\/\//i.test(entry.target)) {
          res.writeHead(503, {
            'Content-Type': 'text/plain; charset=utf-8',
            ...SECURITY_NO_CACHE_HEADERS
          });
          res.end(`Redirect target not configured for /go/${slug}`);
          return;
        }
        const location = resolveRedirectUrl(entry.target, reqUrl.searchParams);
        res.writeHead(302, {
          Location: location,
          ...SECURITY_NO_CACHE_HEADERS
        });
        res.end();
        return;
      }

      // 1.5 Canonical 301 alias redirects (never affects /go/* or valid non-trailing-slash /brands/<id> routes)
      if (Object.prototype.hasOwnProperty.call(CANONICAL_301_ALIASES, pathname)) {
        res.writeHead(301, {
          Location: CANONICAL_301_ALIASES[pathname]
        });
        res.end();
        return;
      }

      // 1.8 Block internal source/data directories when serving from ROOT_DIR
      const lowerPath = pathname.toLowerCase();
      if (
        BLOCKED_INTERNAL_EXACT.has(lowerPath) ||
        BLOCKED_INTERNAL_PREFIXES.some((prefix) => lowerPath.startsWith(prefix))
      ) {
        res.writeHead(404, {
          'Content-Type': 'text/plain; charset=utf-8',
          'X-Robots-Tag': 'noindex, nofollow',
          'Cache-Control': 'no-store'
        });
        res.end('Not Found');
        return;
      }

      // 2. Prevent path traversal outside distDir
      const normalized = path.posix.normalize(pathname);
      if (normalized.includes('..')) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      const relPath = normalized.replace(/^\/+/, '');
      let candidate = path.join(resolvedDist, relPath);

      let stat = null;
      try {
        stat = await fs.stat(candidate);
      } catch {
        stat = null;
      }

      if (stat && stat.isDirectory()) {
        candidate = path.join(candidate, 'index.html');
        try {
          stat = await fs.stat(candidate);
        } catch {
          stat = null;
        }
      } else if (!stat && !path.extname(candidate)) {
        const dirIndex = path.join(resolvedDist, relPath, 'index.html');
        try {
          stat = await fs.stat(dirIndex);
          candidate = dirIndex;
        } catch {
          stat = null;
        }
      }

      if (stat && stat.isFile()) {
        const ext = path.extname(candidate).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        const body = await fs.readFile(candidate);
        res.writeHead(200, { 'Content-Type': contentType });
        res.end(body);
        return;
      }

      // 3. Custom 404 page
      const notFoundPath = path.join(resolvedDist, '404.html');
      if (existsSync(notFoundPath)) {
        const body = await fs.readFile(notFoundPath);
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(body);
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`Server error: ${err.message}`);
    }
  });
}

// Run standalone when invoked directly (`node server/preview-server.mjs`)
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 4173);
  const server = createPreviewServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`[preview] 机场精选评测网 HTTP 预览服务器已启动: http://127.0.0.1:${port}/`);
  });
}
