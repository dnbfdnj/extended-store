// Same-origin API proxy for the Netlify address.
// The store backend stays on the Cloudflare Worker; visitors only see the Netlify domain.
const UPSTREAM = (
  process.env.API_ORIGIN || 'https://veyra-store-n9ftbx-preview.freebuff.site'
).replace(/\/+$/, '');
const UPSTREAM_HOST = new URL(UPSTREAM).host;
const FUNCTION_PREFIX = '/.netlify/functions/api';

function upstreamPath(pathname, search) {
  let path = pathname;
  if (path === FUNCTION_PREFIX || path.startsWith(`${FUNCTION_PREFIX}/`)) {
    const rest = path.slice(FUNCTION_PREFIX.length);
    path = rest ? `/api${rest}` : '/api';
  }
  return `${path}${search}`;
}

export default async (request) => {
  const incoming = new URL(request.url);
  const headers = new Headers(request.headers);
  const publicHost = (headers.get('x-forwarded-host') || headers.get('host') || incoming.host)
    .split(',')[0]
    .trim();

  headers.delete('host');
  headers.delete('content-length');
  headers.delete('accept-encoding');
  headers.set('x-forwarded-host', publicHost);
  headers.set('x-forwarded-proto', 'https');

  const init = { method: request.method, headers, redirect: 'manual' };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = await request.arrayBuffer();
  }

  let upstream;
  try {
    upstream = await fetch(`${UPSTREAM}${upstreamPath(incoming.pathname, incoming.search)}`, init);
  } catch {
    return new Response(JSON.stringify({ error: 'The store is temporarily unavailable. Please try again.' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.delete('content-encoding');
  responseHeaders.delete('content-length');
  responseHeaders.delete('transfer-encoding');

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
};

export const config = {
  path: '/api/*',
};
