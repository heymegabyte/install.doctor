import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { verifyInfisicalCredentialDestination as verify } from "../../../scripts/check-infisical-credential-destination.mjs";
import { verifyInfisicalWorkloadAccess } from "../../../scripts/check-infisical-workload-access.mjs";

const origin = "https://vault.example.test";
const plan = {
  origin, organizationId: "org-demo", projectId: "project-demo",
  environment: "prod", environmentId: "env-1", folderId: "folder-1", path: "/workloads/demo",
};
const env = { slug: "prod", id: "env-1" };
const folder = { name: "demo", id: "folder-1", envId: "env-1" };
const project = { id: plan.projectId, orgId: plan.organizationId, deletedEnvironments: [], environments: [env] };
const verified = { project: "verified", environment: "verified", folder: "verified" };

async function exercise(first, second, expected) {
  const calls = [];
  const result = await verify(plan, origin, "fixture", async (url, options) => {
    calls.push([url.href, options.method, options.redirect]);
    return calls.length === 1 ? first : second;
  });
  assert.deepEqual(calls, [
    [origin + "/api/v1/projects/project-demo", "GET", "error"],
    [origin + "/api/v2/folders?projectId=project-demo&environment=prod&path=%2Fworkloads", "GET", "error"],
  ].slice(0, expected.environment === "verified" ? 2 : 1));
  assert.deepEqual(result, expected);
}

test("valid sibling rows and punctuation in unrelated metadata remain usable", async () => {
  const first = Response.json({ project: {
    ...project, note: '":{}', environments: [{ slug: "dev", id: "env-2" }, env],
  } });
  const second = Response.json({ folders: [folder, { ...folder, name: "another folder", id: "folder-2" }] });
  await exercise(first, second, verified);
});

for (const [label, extra] of Object.entries({
  alias: { ...env, slug: "dev" }, duplicate: { ...env, id: "env-2" },
  null: null, array: { id: ["env-1"], slug: ["prod"] },
  missing: { slug: "dev" }, empty: { id: "env-2", slug: "" },
})) {
  test("stop before folder lookup on environment " + label, async () => {
    await exercise(Response.json({ project: { ...project, environments: [env, extra] } }), null,
      { ...verified, environment: "scope_mismatch", folder: "unchecked" });
  });
}

for (const [label, extra] of Object.entries({
  alias: { ...folder, name: "other" }, duplicate: { ...folder, id: "folder-2" },
  null: null, malformed: { ...folder, name: ["demo"] }, missing: { id: "folder-1" },
  wrongParent: { id: "folder-2", name: "other", envId: "dev" },
})) {
  test("reject folder " + label, async () => {
    await exercise(Response.json({ project }), Response.json({ folders: [folder, extra] }),
      { ...verified, folder: "scope_mismatch" });
  });
}

for (const stage of ["project", "folder"]) {
  const payload = JSON.stringify(stage === "project" ? { project } : { folders: [folder] });
  for (const [label, make] of Object.entries({
    partial: () => new Response(payload, { status: 206 }),
    range: () => new Response(payload, { headers: { "content-range": "bytes 0-99/200" } }),
    redirected: () => Object.defineProperty(new Response(payload), "redirected", { value: true }),
    duplicate: () => new Response(payload.replace('"id":', '"id":"other","id":')),
    escaped: () => new Response(payload.replace('"id":', '"\\u0069d":"other","id":')),
    oversized: () => new Response(payload.padEnd(524289)),
    empty: () => new Response(null),
    invalidEncoding: () => new Response(Buffer.concat([
      Buffer.from('{"unrelated":"'), Buffer.from([255]), Buffer.from('",'+payload.slice(1)),
    ])),
  })) {
    test(stage + " refuses " + label + " reply", async () => {
      if (stage === "project") {
        await exercise(make(), null, { project: "unverified", environment: "unchecked", folder: "unchecked" });
      } else {
        await exercise(Response.json({ project }), make(), { ...verified, folder: "unverified" });
      }
    });
  }
}

test("ambiguous control folder blocks both workload probes", async () => {
  const target = { ...plan, digest: "a".repeat(64) };
  const control = { ...plan, path: "/workloads/control", folderId: "control-id", digest: "b".repeat(64) };
  const calls = [];
  const result = await verifyInfisicalWorkloadAccess({ target, control }, origin,
    { metadata: "meta", target: "one", control: "two" }, async url => {
      calls.push(url.pathname);
      if (calls.length % 2) return Response.json({ project });
      if (calls.length === 2) return Response.json({ folders: [folder] });
      const item = { ...folder, name: "control", id: "control-id" };
      return Response.json({ folders: [item, { ...item, name: "other" }] });
    });
  assert.deepEqual(calls, Array(2).fill(["/api/v1/projects/project-demo", "/api/v2/folders"]).flat());
  assert.deepEqual(result, { scope: "unverified", targetRead: "unchecked", controlRead: "unchecked",
    targetFromControl: "unchecked", controlFromTarget: "unchecked" });
});

for (const script of ["credential-destination", "workload-access"]) {
  test(script + " rejects ambiguous CLI input before any access", t => {
    const dir = mkdtempSync(join(tmpdir(), "scope-fixture-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const cli = fileURLToPath(new URL("../../../scripts/check-infisical-" + script + ".mjs", import.meta.url));
    const file = join(dir, "input.json");
    for (const body of ['{"id":"private-marker","\\u0069d":"test"}', Buffer.from([34, 255, 34])]) {
      writeFileSync(file, body);
      const child = spawnSync(process.execPath, [cli, file], { env: { HOME: dir }, encoding: "utf8", timeout: 5000 });
      assert.equal(child.status, 2);
      assert.equal(child.stdout, "");
      assert.doesNotMatch(child.stderr, /private-marker/);
    }
  });
}

test("typed configuration and authentication errors stop before metadata", async () => {
  let calls = 0;
  for (const [input, token] of [
    [{ ...plan, origin: [origin] }, "fixture"], [plan, ["fixture"]], [plan, "bad token"],
    [{ ...plan, path: "/" }, "fixture"], [{ ...plan, environment: ["prod"] }, "fixture"],
  ]) {
    assert.deepEqual(await verify(input, origin, token, () => { calls++; }),
      { project: "configuration_unverified", environment: "unchecked", folder: "unchecked" });
  }
  assert.equal(calls, 0);
});

test("malformed collections and a missing leaf do not prove identity", async () => {
  for (const invalid of [{}, [], null]) {
    await exercise(Response.json({ project: { ...project, environments: invalid } }), null,
      { ...verified, environment: "scope_mismatch", folder: "unchecked" });
    await exercise(Response.json({ project }), Response.json({ folders: invalid }),
      { ...verified, folder: "scope_mismatch" });
  }
  await exercise(Response.json({ project }), Response.json({ folders: [{ ...folder, id: "other", name: "other" }] }),
    { ...verified, folder: "scope_mismatch" });
});

test("bounded replies permit exactly 512 KiB and reject a stream crossing the limit", async () => {
  const exact = new TextEncoder().encode(JSON.stringify({ project }).padEnd(524288));
  await exercise(new Response(exact), Response.json({ folders: [folder] }), verified);
  let cancelled = false;
  const chunks = [exact, Uint8Array.of(32)];
  const response = new Response(new ReadableStream({
    pull(controller) {
      if (chunks.length) controller.enqueue(chunks.shift());
      else controller.close();
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 }));
  await exercise(response, null, { project: "unverified", environment: "unchecked", folder: "unchecked" });
  assert.equal(cancelled, true);
});

test("destination command reports the reviewed result only", t => {
  const dir = mkdtempSync(join(tmpdir(), "scope-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const scopeFile = join(dir, "scope.json");
  const setup = join(dir, "stub.mjs");
  const cli = fileURLToPath(new URL("../../../scripts/check-infisical-credential-destination.mjs", import.meta.url));
  writeFileSync(scopeFile, JSON.stringify(plan));
  const env = { HOME: dir, INFISICAL_METADATA_TOKEN: "fixture", INFISICAL_TRUSTED_ORIGIN: origin };
  for (const code of [0, 1]) {
    const folders = code ? [folder, { ...folder, name: "alias" }] : [folder];
    const replies = [{ project }, { folders: folders.map(row => ({ ...row, description: "private-marker" })) }];
    writeFileSync(setup, "const replies = " + JSON.stringify(replies) +
      "; globalThis.fetch = async () => Response.json(replies.shift());");
    const result = spawnSync(process.execPath, ["--import", setup, cli, scopeFile], {
      env, encoding: "utf8", timeout: 5000,
    });
    assert.equal(result.status, code);
    assert.equal(result.stderr, "");
    assert.deepEqual(JSON.parse(result.stdout), code ? { ...verified, folder: "scope_mismatch" } : verified);
  }
});

test("an explicit error cannot accompany a successful metadata receipt", async () => {
  for (const flags of [{ success: false }, { success: "true" }, { error: "failed" },
    { errors: ["failed"] }, { errors: {} }]) {
    await exercise(Response.json({ project, ...flags }), null,
      { project: "unverified", environment: "unchecked", folder: "unchecked" });
    await exercise(Response.json({ project }), Response.json({ folders: [folder], ...flags }),
      { ...verified, folder: "unverified" });
  }
  await exercise(Response.json({ project, success: true, errors: [] }),
    Response.json({ folders: [folder], error: null }), verified);
});

test("workload command preserves the unchecked verdict without authentication", t => {
  const dir = mkdtempSync(join(tmpdir(), "scope-workload-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = fileURLToPath(new URL("../../../scripts/check-infisical-workload-access.mjs", import.meta.url));
  const file = join(dir, "input.json");
  writeFileSync(file, JSON.stringify({ target: plan, control: plan }));
  const child = spawnSync(process.execPath, [cli, file], { env: { HOME: dir }, encoding: "utf8", timeout: 5000 });
  assert.equal(child.status, 1);
  assert.equal(child.stderr, "");
  assert.deepEqual(JSON.parse(child.stdout), { scope: "unverified", targetRead: "unchecked", controlRead: "unchecked",
    targetFromControl: "unchecked", controlFromTarget: "unchecked" });
});
