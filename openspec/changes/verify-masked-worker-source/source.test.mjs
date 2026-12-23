import assert from "node:assert/strict";
import test from "node:test";

const id = i => String(i).repeat(8) + "-1111-4111-8111-111111111111";
const plan = {
  organizationId: id(1), projectId: id(2), projectName: "example.test", environmentId: id(3),
  folderId: id(4), connectionId: id(5), connectionName: "example-workers",
  syncId: id(6), syncName: "example-sync", worker: "example-worker",
};
const environment = { id: id(3), name: "Production", slug: "prod" };
const project = { id: id(2), orgId: id(1), deletedEnvironments: [], name: plan.projectName, environments: [environment] };
const lastSyncedAt = "2025-01-01T01:02:03.456Z";
const secretSync = {
  id: id(6), name: plan.syncName, projectId: id(2), environment,
  folderId: id(4), folder: { id: id(4), path: "/" },
  connectionId: id(5), connection: { id: id(5), app: "cloudflare", name: plan.connectionName },
  destination: "cloudflare-workers", destinationConfig: { scriptId: plan.worker, variableType: "secret_text" },
  isAutoSyncEnabled: true, includeAllSubFolders: false,
  syncOptions: { disableSecretDeletion: true, syncNonSecretBindings: false,
    includeAllSubFolders: false, initialSyncBehavior: "overwrite-destination" },
  lastSyncResult: "succeeded", lastSyncJobId: "fixture-job", lastSyncMessage: "private_marker", syncStatus: "succeeded", lastSyncedAt,
};
const raw = JSON.stringify(plan);
import * as sync from "../../../scripts/check-infisical-worker-sync.mjs";

const expected = ["FIRST", "SECOND"];
const latestEditAt = "2025-01-02T01:02:03.456Z";
const secrets = expected.map((secretKey, i) => ({
  id: id(i+7), _id: id(i+7), workspace: plan.projectId, type: "shared", version: 1,
  environment: "prod", secretPath: "/", secretKey, secretValueHidden: true,
  secretComment: "never-print", updatedAt: i ? latestEditAt : lastSyncedAt,
}));
const result = { state: "source_observed", count: 2, latestEditAt, lastSyncedAt };
const base = "https://app.infisical.com/api/";
async function check(body, want = { state: "unverified" }, keys = expected, calls = 3, destination = secretSync) {
  let sessions = 0;
  const urls = [];
  const observed = await sync.verifyWorkerSource(raw, keys, () => { sessions++; return "fixture"; }, (url, options) => {
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.authorization, "Bearer fixture");
    urls.push(String(url));
    if (urls.length === 1) return Response.json({ project });
    if (urls.length === 2) return Response.json({ secretSync: destination });
    return body instanceof Response ? body : Response.json(body);
  });
  assert.deepEqual(observed, want);
  assert.equal(sessions, calls ? 1 : 0);
  assert.deepEqual(urls, [
    base + "v1/projects/" + plan.projectId,
    base + "v1/secret-syncs/cloudflare-workers/" + plan.syncId,
    base + "v4/secrets?projectId=" + plan.projectId + "&environment=prod&secretPath=%2F&viewSecretValue=false&expandSecretReferences=false&recursive=false&includePersonalOverrides=false&includeImports=false",
  ].slice(0, calls));
}

test("reports a newer visible edit separately and discards all provider details", async () => {
  await check({ secrets, imports: [] }, result);
  await check({ secrets: [...secrets].reverse() }, result);
});
test("checks the plan before opening a session or reading any source", async () => {
  for (const keys of [[], false, "FIRST", ["A","A"], [null], ["A-b"], ["A".repeat(129)], Array(129).fill("A")]) {
    await check(null, undefined, keys, 0);
  }
  await check(null, undefined, expected, 2, { ...secretSync, syncStatus: "failed" });
});
test("withholds malformed, partial or ambiguous evidence", async () => {
  for (const body of [null, {}, {secrets: "xx"}, {secrets: []}, {secrets: [secrets[0]]},
    {secrets: [...secrets, secrets[0]]}, {secrets, imports: [{}]}, {secrets, imports: null},
    {secrets: [secrets[0], null]}, new Response("private", { status: 403 }),
    new Response('{"secrets":[],"secrets":'+JSON.stringify(secrets)+'}')]) await check(body);
});
test("fails closed on wrong scope, aliases, exposure and time anomalies", async () => {
  for (const [field, values] of Object.entries({
    id: [null, id(7), "bad"], _id: [null, id(7)], workspace: [null, id(9)],
    environment: ["dev", null], type: ["personal", null], secretPath: ["/nested", null],
    secretValueHidden: [false, "true", null], secretKey: ["FIRST", "OTHER", null],
    version: [null, 0, -1, 1.5, "1", Number.MAX_SAFE_INTEGER + 1],
    updatedAt: [null, 42, "broken", "1970-01-01T00:00:00.000Z", "2026-02-31T00:00:00.000Z", "2999-01-01T00:00:00.000Z"],
  })) {
    for (const value of [...values, undefined]) await check({secrets:[secrets[0],{...secrets[1],[field]:value}]});
  }
});
test("bounds the expected names without implicitly accepting a partial set", async () => {
  const keys = Array.from({length:129}, (_,i) => "_" + String(i).padStart(127, "0"));
  await check(null, undefined, keys, 0);
  await check(null, undefined, ["1NAME"], 0);
  await check(null, undefined, ["lower"], 0);
  keys.pop();
  const rows = keys.map((secretKey,i) => {
    const value = String(i).padStart(8,"0")+"-1111-4111-8111-111111111111";
    return {...secrets[1],id:value,_id:value,secretKey};
  });
  await check({secrets:rows},{...result,count:128},keys);
});

async function inspect(stage, transform, wanted = { state: "unverified" }) {
  let reads = 0;
  const observed = await sync.verifyWorkerSource(raw, expected, () => "fixture", () => {
    const current = reads++;
    const body = structuredClone([{ project }, { secretSync }, { secrets }][current]);
    return current === stage ? transform(body) : Response.json(body);
  });
  assert.deepEqual(observed, wanted);
  assert.equal(reads, wanted.state === "unverified" ? stage + 1 : 3);
}

for (const [index, name] of ["project", "sync", "list"].entries()) {
  test(name + " stops on ambiguous envelopes without exposing diagnostics", async () => {
    for (const extra of [
      { success: false }, { success: 1 }, { success: null }, { error: "private_marker" },
      { error: false }, { errors: ["private_marker"] }, { errors: {} }, { errors: "" },
      { nextCursor: "private_marker" }, { hasMore: true }, { pagination: {} }, { offset: 1 },
      { statusCode: 403 }, { extra: null },
    ]) await inspect(index, body => Response.json({ ...body, ...extra }));
    await inspect(index, body => Response.json({ ...body, success: true, error: null, errors: [] }), result);
    await inspect(index, body => Response.json({ ...body, errors: null }), result);
  });
  test(name + " cancels ambiguous transport before reading the body", async () => {
    for (const headers of [{ Location: "" }, { "Content-Range": "items 0-1/3" },
      { Link: '</other>; rel="next"' }]) {
      let cancelled = false;
      await inspect(index, () => new Response(new ReadableStream({
        start(controller) { controller.enqueue(new Uint8Array([123])); },
        pull(controller) { controller.close(); },
        cancel() { cancelled = true; },
      }, { highWaterMark: 0 }), { headers }));
      assert.equal(cancelled, true);
    }
  });
}

test("only accepts complete list totals and matching identifiers", async () => {
  for (const totalCount of [0, 1, 3, "2", null]) await check({ secrets, totalCount });
  await check({ secrets, totalCount: 2 }, result);
  for (const key of ["projectId", "environmentId"]) {
    for (const value of [null, id(9)]) await check({ secrets: [{ ...secrets[0], [key]: value }, secrets[1]] });
    await check({ secrets: [{ ...secrets[0], [key]: plan[key] }, secrets[1]] }, result);
  }
  await inspect(0, body => Response.json({ ...body, totalCount: 1 }));
  await inspect(1, body => Response.json({ ...body, imports: [] }));
});

test("rejects ambiguous Production and inconsistent sync metadata at the first read", async () => {
  for (const name of ["Production", "PRODUCTION", " production "]) {
    const alias = { id: id(9), slug: "alternative", name };
    await inspect(0, () => Response.json({ project: { ...project, environments: [environment, alias] } }));
  }
  for (const patch of [{ environmentId: id(9) }, { environmentId: null },
    { lastSyncedAt: "1970-01-01T00:00:00.000Z" }, { lastSyncedAt: "1969-01-01T00:00:00.000Z" }]) {
    await inspect(1, () => Response.json({ secretSync: { ...secretSync, ...patch } }));
  }
  await inspect(1, () => Response.json({ secretSync: { ...secretSync, environmentId: plan.environmentId } }), result);
});

test("rejects conflicting optional parent identifiers and Production slug aliases", async () => {
  const alias = { id: id(9), slug: " PrOd ", name: "alternative" };
  await inspect(0, () => Response.json({ project: { ...project, environments: [environment, alias] } }));
  for (const [stage, path, field, expectedId] of [
    [0, ["project", "environments", 0], "projectId", plan.projectId],
    [1, ["secretSync", "environment"], "projectId", plan.projectId],
    [1, ["secretSync", "folder"], "envId", plan.environmentId],
    [1, ["secretSync", "folder"], "environmentId", plan.environmentId],
    [1, ["secretSync", "folder"], "projectId", plan.projectId],
    [2, ["secrets", 0], "folderId", plan.folderId],
  ]) {
    for (const value of [null, id(9), expectedId]) {
      await inspect(stage, body => {
        const target = path.reduce((node, key) => node[key], body);
        target[field] = value;
        return Response.json(body);
      }, value === expectedId ? result : undefined);
    }
  }
});

test("unrelated malformed environments and matching malformed row IDs cannot hide ambiguity", async () => {
  const good = { id: id(9), slug: "dev", name: "Development" };
  for (const patch of [{ id: [id(9)] }, { id: "invalid" }, { name: 3 }, { name: "" },
    { slug: 3 }, { slug: "" }, { slug: " PROD " }, { slug: "PROD" }, { slug: " prod " }]) {
    await inspect(0, () => Response.json({ project: { ...project, environments: [environment, { ...good, ...patch }] } }));
  }
  await inspect(0, () => Response.json({ project: { ...project, environments: [environment, good] } }), result);
  for (const value of ["invalid", 123, null]) {
    await check({ secrets: [{ ...secrets[0], id: value, _id: value }, secrets[1]] });
  }
});

test("timestamps equal to the observation time are valid", async t => {
  t.mock.method(Date, "now", () => Date.parse(latestEditAt));
  await check({ secrets }, { ...result, lastSyncedAt: latestEditAt }, expected, 3,
    { ...secretSync, lastSyncedAt: latestEditAt });
});

const records = [
  [0, ["project"]], [0, ["project", "environments", 0]],
  [1, ["secretSync"]], [1, ["secretSync", "environment"]],
  [1, ["secretSync", "folder"]], [1, ["secretSync", "connection"]],
  [1, ["secretSync", "destinationConfig"]], [1, ["secretSync", "syncOptions"]],
  [2, ["secrets", 0]], [2, ["secrets", 1]],
];

for (const [stage, path] of records) {
  test(path.join(".") + " cannot conceal failed or partial evidence inside a successful response", async () => {
    for (const patch of [
      { success: false }, { success: 1 }, { success: null }, { error: "private_marker" },
      { error: false }, { errors: ["private_marker"] }, { errors: {} }, { errors: "" },
      { statusCode: 403 }, { statusCode: "200" }, { statusCode: 206 },
      { partial: true }, { partial: 0 }, { hasMore: true }, { hasMore: "false" },
      { hasNextPage: true }, { nextCursor: "private_marker" }, { nextCursor: false },
      { nextPage: 2 }, { nextPageToken: "private_marker" }, { next_page_token: 5 }, { pagination: {} },
    ]) {
      await inspect(stage, body => {
        body.success = true;
        Object.assign(path.reduce((node, key) => node[key], body), patch);
        return Response.json(body);
      });
    }
  });

  test(path.join(".") + " preserves complete records and opaque metadata", async () => {
    await inspect(stage, body => {
      const labels = { success: false, error: "private_marker", hasMore: true, pagination: {} };
      Object.assign(path.reduce((node, key) => node[key], body), {
        success: true, error: null, errors: [], statusCode: 200,
        hasMore: false, hasNextPage: false, partial: false, nextPage: null,
        nextCursor: "", nextPageToken: "", next_page_token: null,
        labels, metadata: labels, notes: JSON.stringify(labels),
      });
      return Response.json(body);
    }, result);
  });
}

test("another environment with partial evidence can hide a Production alias", async () => {
  const other = { id: id(9), slug: "dev", name: "Development", hasMore: true };
  await inspect(0, body => {
    body.project.environments.push(other);
    return Response.json(body);
  });
});
