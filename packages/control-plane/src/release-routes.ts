import { Hono } from 'hono';
import { Env } from './env';
import { projectPublicReleaseEvidence, readReleaseEvidenceObject } from './release-evidence-view';
import { lookupDesktopReleaseObject, lookupReleaseObject } from './release-store';

export const releaseRoutes = new Hono();

// Immutable release bytes. Storage is deliberately an optional binding: a deployment that has not
// provisioned it returns 503 rather than falling through to a mutable source or another bucket.
releaseRoutes.get('/releases/:releaseId/:file', async (c) => {
  const env = Env.parse(c.env);
  const desktopHost = new URL(c.req.url).hostname === 'desktop.tools';
  const release = desktopHost
    ? await lookupDesktopReleaseObject(env.RELEASES, c.req.param('releaseId'), c.req.param('file'))
    : await lookupReleaseObject(env.RELEASES, c.req.param('releaseId'), c.req.param('file'));
  if (release.status === 'invalid') return c.json({ error: 'release_not_found' }, 404);
  if (release.status === 'unavailable') {
    return c.json({ error: 'release_storage_not_configured' }, 503);
  }
  if (release.status === 'missing') return c.json({ error: 'release_not_found' }, 404);

  const headers = new Headers({
    'content-type': release.contentType,
    'cache-control': 'public, max-age=31536000, immutable, no-transform',
    'x-content-type-options': 'nosniff',
  });
  if (release.body.size !== undefined) headers.set('content-length', String(release.body.size));
  return new Response(release.body.body, { status: 200, headers });
});

// Public, release-scoped evidence view. This is intentionally unavailable on
// tenant profile and legacy hosts: it contains no tenant selector, session
// context, raw rationale/evidence, or arbitrary source fields. Every displayed
// claim is recomputed from exact immutable bytes and their signed-manifest pins.
releaseRoutes.get('/api/releases/:releaseId/evidence', async (c) => {
  if (new URL(c.req.url).hostname !== 'desktop.tools') return c.json({ error: 'not_found' }, 404);
  const env = Env.parse(c.env); const releaseId = c.req.param('releaseId');
  const names = ['manifest', 'catalog.json', 'release.sbom.json', 'release.provenance.json',
    'release.spdx.json', 'release.exploitability.json'] as const;
  const values = new Map<string, Uint8Array>();
  try {
    for (const name of names) {
      const object = await lookupDesktopReleaseObject(env.RELEASES, releaseId, name);
      if (object.status === 'invalid' || object.status === 'missing') return c.json({ error: 'release_not_found' }, 404);
      if (object.status === 'unavailable') return c.json({ error: 'release_evidence_unavailable' }, 503);
      values.set(name, await readReleaseEvidenceObject(object.body.body, object.body.size));
    }
    const [manifest, catalog, sbom, provenance, spdx, exploitability] = names.map(name => values.get(name));
    if (!manifest || !catalog || !sbom || !provenance || !spdx || !exploitability) {
      throw new Error('Incomplete public release evidence');
    }
    const view = await projectPublicReleaseEvidence({ releaseId, manifest, catalog, sbom, provenance, spdx, exploitability });
    return c.json(view, 200, { 'cache-control': 'public, max-age=300, stale-while-revalidate=60, no-transform' });
  } catch {
    // Invalid or cross-release evidence is indistinguishable from unavailable
    // evidence publicly; detailed validation failures stay in internal logs.
    return c.json({ error: 'release_evidence_invalid' }, 503, { 'cache-control': 'no-store' });
  }
});
