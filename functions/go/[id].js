import { REDIRECT_MAP } from './_redirects-map.js';

/**
 * Cloudflare Pages Function — 服务端 HTTP 302 无感直达路由 (/go/<id>)
 * 优先读取环境变量 REDIRECT_MAP_JSON，未配置时回落到构建生成的服务端映射模块 ./_redirects-map.js。
 */
export async function onRequestGet(context) {
  const { params, request, env } = context;
  const slug = String(params.id || '').trim().replace(/\/+$/, '').toLowerCase();

  const headers = new Headers({
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow'
  });

  if (!slug) {
    return new Response('Brand slug required', { status: 404, headers });
  }

  let map = REDIRECT_MAP;
  if (env && env.REDIRECT_MAP_JSON) {
    try {
      map = JSON.parse(env.REDIRECT_MAP_JSON);
    } catch {
      return new Response('Invalid redirect configuration', { status: 500, headers });
    }
  }

  const entry = map[slug];
  const target = typeof entry === 'string' ? entry : entry?.target;
  if (!target || !/^https?:\/\//i.test(target)) {
    return new Response('Brand redirect not configured', { status: 404, headers });
  }

  const reqUrl = new URL(request.url);
  let location = target;
  let hasExtra = false;
  for (const _ of reqUrl.searchParams.entries()) {
    hasExtra = true;
    break;
  }

  if (hasExtra) {
    const dest = new URL(target);
    for (const [k, v] of reqUrl.searchParams.entries()) {
      if (!dest.searchParams.has(k)) {
        dest.searchParams.append(k, v);
      }
    }
    location = dest.toString();
  }

  headers.set('Location', location);
  return new Response(null, { status: 302, headers });
}

export const onRequestHead = onRequestGet;
