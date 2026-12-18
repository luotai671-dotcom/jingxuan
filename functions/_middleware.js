const BLOCKED_PREFIXES = ['/src/', '/data/', '/scripts/', '/server/', '/docs/', '/dist/', '/node_modules/', '/.git/'];
const BLOCKED_EXACT = new Set([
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

/**
 * Cloudflare Pages 全局中间件：拦截根目录部署时对源码/数据/配置目录的直接访问，防止内部文件与 AFF 原始配置泄露。
 */
export async function onRequest(context) {
  const url = new URL(context.request.url);
  const rawPath = decodeURIComponent(url.pathname).toLowerCase();

  if (BLOCKED_EXACT.has(rawPath) || BLOCKED_PREFIXES.some((prefix) => rawPath.startsWith(prefix))) {
    return new Response('Not Found', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'no-store'
      }
    });
  }

  return context.next();
}
