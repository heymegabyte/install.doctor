import assert from "node:assert/strict";
import test from "node:test";

const id = i => String(i).repeat(8) + "-1111-4111-8111-111111111111";
const plan = {
  organizationId: id(1), projectId: id(2), projectName: "example.test", environmentId: id(3),
  folderId: id(4), connectionId: id(5), connectionName: "example-workers",
  syncId: id(6), syncName: "example-sync", worker: "example-worker",
};
const environment = { id: id(3), name: "Production", slug: "prod" };
const project = { id: id(2), orgId: id(1), name: plan.projectName, environments: [environment] };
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
