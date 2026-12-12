import { Hono } from 'hono';
import {
  blueprintDigest, canonicalizeBlueprintValue, exportMarkdown, importMarkdown, validateBlueprint, type Blueprint, type EnvironmentBlueprint,
} from '../../aid-core/src/core';

const envErr = (error: unknown) => (error instanceof Error ? error.message : String(error));
export const blueprintRoutes = new Hono();

blueprintRoutes.post('/api/environment/validate', async (c) => {
  try {
    const bp = validateBlueprint(await c.req.json<unknown>());
    return c.json({ valid: true, revision: bp.revision, digest: await blueprintDigest(bp) });
  } catch (e) {
    return c.json({ valid: false, error: envErr(e) }, 400);
  }
});
blueprintRoutes.post('/api/environment/export', async (c) => {
  try {
    return c.text(exportMarkdown(await c.req.json<unknown>()), 200, { 'content-type': 'text/markdown; charset=utf-8' });
  } catch (e) {
    return c.json({ error: envErr(e) }, 400);
  }
});
blueprintRoutes.post('/api/environment/import', async (c) => {
  try {
    const bp = importMarkdown(await c.req.text());
    return c.json({ blueprint: bp, digest: await blueprintDigest(bp) });
  } catch (e) {
    return c.json({ error: envErr(e) }, 400);
  }
});

// Structured blueprint-vs-blueprint diff for the §9 Environment "Diff" action — added/removed/changed
// packages, machines, services, routing, skills, privacy, revision. A pure view over two validated
// blueprints (no persistence yet); `changed` reflects any difference the digests would capture.
function diffMembers(
  label: string,
  from: ReadonlyArray<{ id: string }>,
  to: ReadonlyArray<{ id: string }>,
  out: Array<{ section: string; detail: string }>,
): void {
  const fa = new Map(from.map((x) => [x.id, JSON.stringify(canonicalizeBlueprintValue(x))]));
  const ta = new Map(to.map((x) => [x.id, JSON.stringify(canonicalizeBlueprintValue(x))]));
  for (const id of ta.keys()) if (!fa.has(id)) out.push({ section: label, detail: '+' + id });
  for (const id of fa.keys()) if (!ta.has(id)) out.push({ section: label, detail: '-' + id });
  for (const id of ta.keys()) if (fa.has(id) && fa.get(id) !== ta.get(id)) out.push({ section: label, detail: '~' + id });
}
function diffBlueprints(from: EnvironmentBlueprint, to: EnvironmentBlueprint): Array<{ section: string; detail: string }> {
  const out: Array<{ section: string; detail: string }> = [];
  if (from.revision !== to.revision) out.push({ section: 'revision', detail: `${from.revision} → ${to.revision}` });
  const fp = new Set(from.defaults.packages);
  const tp = new Set(to.defaults.packages);
  const added = [...tp].filter((p) => !fp.has(p));
  const removed = [...fp].filter((p) => !tp.has(p));
  if (added.length) out.push({ section: 'defaults.packages', detail: '+' + added.join(', ') });
  if (removed.length) out.push({ section: 'defaults.packages', detail: '-' + removed.join(', ') });
  diffMembers('machines', from.machines, to.machines, out);
  diffMembers('services', from.services, to.services, out);
  for (const k of ['engine', 'preferredProvider', 'allowPremium', 'maxTaskCostMicros'] as const)
    if (from.routing[k] !== to.routing[k]) out.push({ section: 'routing.' + k, detail: `${String(from.routing[k])} → ${String(to.routing[k])}` });
  if (from.skills.commit !== to.skills.commit)
    out.push({ section: 'skills.commit', detail: `${from.skills.commit.slice(0, 8)} → ${to.skills.commit.slice(0, 8)}` });
  for (const k of ['shellAnalysis', 'screenshots', 'terminalInput', 'productLearning'] as const)
    if (from.privacy[k] !== to.privacy[k]) out.push({ section: 'privacy.' + k, detail: `${String(from.privacy[k])} → ${String(to.privacy[k])}` });
  return out;
}
blueprintRoutes.post('/api/environment/diff', async (c) => {
  try {
    const body = await c.req.json<{ from?: unknown; to?: unknown }>();
    const from = validateBlueprint(body.from);
    const to = validateBlueprint(body.to);
    const changes = diffBlueprints(from, to);
    return c.json({ changed: changes.length > 0, fromDigest: await blueprintDigest(from), toDigest: await blueprintDigest(to), changes });
  } catch (e) {
    return c.json({ error: envErr(e) }, 400);
  }
});

// Bucket a diff (observed → desired) into reconciliation actions + a blast-radius count.
// '+' = desired has it, observed lacks it → install; '-' = observed has it, desired drops it →
// remove; '~' and scalar 'X → Y' changes → reconfigure.
function planSummary(changes: ReadonlyArray<{ section: string; detail: string }>) {
  let install = 0,
    remove = 0,
    reconfigure = 0;
  for (const ch of changes) {
    const c0 = ch.detail[0];
    if (c0 === '+') install++;
    else if (c0 === '-') remove++;
    else reconfigure++;
  }
  return { total: changes.length, install, remove, reconfigure, noop: changes.length === 0 };
}

// Shared apply-PREVIEW computation (observed → desired for a tenant) — one owner for the dry-run plan,
// reused by the tenant-in-body endpoint and the device-scoped one. Returns a {status, body} envelope so
// each caller forwards it with c.json(). Invalid observed → 400, no stored desired → 404.
export async function computeApplyPreview(
  db: D1Database,
  tenant: string,
  observedRaw: unknown,
  expectedRevision?: string,
): Promise<{ status: 200 | 400 | 404 | 409; body: Record<string, unknown> }> {
  let observed: Blueprint;
  try {
    observed = validateBlueprint(observedRaw);
  } catch (e) {
    return { status: 400, body: { error: 'invalid_request', detail: e instanceof Error ? e.message : String(e) } };
  }
  const row = await db.prepare('SELECT markdown FROM blueprints WHERE tenant = ?').bind(tenant).first<{ markdown: string }>();
  if (!row) return { status: 404, body: { error: 'no_desired_state', tenant, detail: 'no stored blueprint for this tenant — PUT /api/environment/current first' } };
  const desired = importMarkdown(row.markdown);
  // §3 invariant: execution must match the plan's expected revision. When the caller declares the
  // revision it planned against, reject a STALE plan (desired has since moved) — P09, reject mistargeted
  // jobs. Omitting expectedRevision preserves the prior unguarded preview behavior (back-compat).
  if (expectedRevision !== undefined && expectedRevision !== '' && expectedRevision !== desired.revision)
    return {
      status: 409,
      body: {
        error: 'revision_mismatch',
        tenant,
        desiredRevision: desired.revision,
        expectedRevision,
        detail: 'the plan is stale — desired state has moved; re-pull (aid pull / aid up) and retry',
      },
    };
  const changes = diffBlueprints(observed, desired);
  return {
    status: 200,
    body: {
      dryRun: true,
      applied: false,
      tenant,
      desiredRevision: desired.revision,
      desiredDigest: await blueprintDigest(desired),
      observedDigest: await blueprintDigest(observed),
      plan: planSummary(changes),
      changes,
    },
  };
}
