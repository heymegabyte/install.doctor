// Exact production Stencil build. Never rewrite another release by pattern alone.
const expected = '79ba79bd2b4e6be32e4d5235f91348ef609586493295513aefe94b9f75a0d59a';
const boundary = 'return import(`./${l}.entry.js${""}`).then((t=>{{Bt.set(l,t)}return t[s]}),zt)';
const replacement = [
  'return import(`./${l}.entry.js`).catch(()=>import(`./${l}.entry.js?retry=1`))',
  '.then(module=>{if(typeof module[s]!=="function")throw new Error("Missing Stencil component "+s);',
  'Bt.set(l,module);return module[s]})'
].join('');

export async function rewrite(source) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  const hash = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
  if (hash !== expected || source.split(boundary).length !== 2) return source;
  // Browsers share the module promise per URL. One new URL retries a transient
  // failure without letting Stencil's error logger swallow a second rejection.
  return source.replace(boundary, () => replacement);
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.hostname !== 'install.doctor' || url.pathname !== '/build/p-10467f0c.js'
        || !['GET', 'HEAD'].includes(request.method) || request.headers.has('range')) {
      return fetch(request);
    }
    const upstream = new Request(request, { method: 'GET' });
    upstream.headers.delete('if-modified-since');
    upstream.headers.delete('if-none-match');
    const response = await fetch(upstream);
    if (response.status !== 200 || !response.headers.get('content-type')?.includes('javascript')) {
      return request.method === 'HEAD' ? new Response(null, response) : response;
    }
    const original = await response.clone().text();
    const body = await rewrite(original);
    if (body === original) return request.method === 'HEAD' ? new Response(null, response) : response;
    const headers = new Headers(response.headers);
    for (const name of ['content-length', 'content-encoding', 'etag', 'last-modified', 'age', 'accept-ranges']) {
      headers.delete(name);
    }
    headers.set('cache-control', 'public, max-age=300');
    headers.set('x-install-doctor-repair', 'lazy-import-v1');
    return new Response(request.method === 'HEAD' ? null : body, { headers });
  }
};
