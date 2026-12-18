/**
 * Cloudflare Pages Function — 服务端 HTTP 302 无感直达路由 (/go/<id>)
 * 生产环境请在 Cloudflare Pages 环境变量中配置 REDIRECT_MAP_JSON。
 */
export async function onRequestGet(context) {
  const { params, request, env } = context;
  const slug = String(params.id || '').trim().toLowerCase();

  const headers = new Headers({
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow'
  });

  if (!slug || !env.REDIRECT_MAP_JSON) {
    return new Response('Redirect service unavailable', { status: 503, headers });
  }

  let map;
  try {
    map = JSON.parse(env.REDIRECT_MAP_JSON);
  } catch {
    return new Response('Invalid redirect configuration', { status: 500, headers });
  }

  const entry = map[slug];
  const target = typeof entry === 'string' ? entry : entry?.target;
  if (!target || !/^https?:\/\//i.test(target)) {
    return new Response('Brand redirect not configured', { status: 404, headers });
  }

  const reqUrl = new URL(request.url);
  const dest = new URL(target);
  for (const [k, v] of reqUrl.searchParams.entries()) {
    if (!dest.searchParams.has(k)) {
      dest.searchParams.append(k, v);
    }
  }

  headers.set('Location', dest.toString());
  return new Response(null, { status: 302, headers });
}
