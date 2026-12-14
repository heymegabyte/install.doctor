import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { rewrite } from './worker.mjs';

test('unknown releases are unchanged', async () => {
  assert.equal(await rewrite('new build'), 'new build');
});

test('unrelated paths and byte ranges reach origin unchanged', async t => {
  t.mock.method(globalThis, 'fetch', async request => new Response(request.headers.get('range') || request.url));
  for (const path of ['/build/p-10467f0c.jsx', '/build/p-b6e7a4df.js', '/']) {
    const request = new Request('https://install.doctor' + path);
    assert.equal(await (await worker.fetch(request)).text(), request.url);
  }
  const request = new Request('https://install.doctor/build/p-10467f0c.js', { headers: { range: 'bytes=0-7' } });
  assert.equal(await (await worker.fetch(request)).text(), 'bytes=0-7');
});
