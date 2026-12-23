import assert from "node:assert/strict";
import test from "node:test";
import { verifyWorkerSync } from "../../../scripts/check-infisical-worker-sync.mjs";
import { verifyInfisicalCredentialDestination } from "../../../scripts/check-infisical-credential-destination.mjs";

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
const success = { state: "verified", lastSyncedAt };

async function check({ input = raw, session = "fixture", first = { project }, second = { secretSync },
  calls = 2, state = "unverified", credentials = 1 } = {}) {
  let reads = 0;
  const requests = [];
  const result = await verifyWorkerSync(input, () => { reads++; return session; }, async (url, options) => {
    requests.push({ url: String(url), options });
    const value = requests.length === 1 ? first : second;
    if (value instanceof Error) throw value;
    return value instanceof Response ? value : Response.json(value);
  });
  assert.equal(reads, credentials);
  const base = "https://app.infisical.com/api/v1/";
  assert.deepEqual(requests.map(r => r.url), [
    base + "projects/" + plan.projectId,
    base + "secret-syncs/cloudflare-workers/" + plan.syncId,
  ].slice(0, calls));
  for (const { options } of requests) {
    assert.equal(options.method, "GET");
    assert.equal(options.body, undefined);
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.authorization, "Bearer fixture");
    assert.equal(options.headers.accept, "application/json");
    assert.ok(options.signal instanceof AbortSignal);
  }
  assert.deepEqual(result, state === "verified" ? success : { state });
}

test("named workload verification still rejects root without access", async () => {
  let calls = 0;
  const result = await verifyInfisicalCredentialDestination(
    { ...plan, origin: "https://app.infisical.com", environment: "prod", path: "/" },
    "https://app.infisical.com", "fixture", () => { calls++; },
  );
  assert.equal(result.project, "configuration_unverified");
  assert.equal(calls, 0);
});

test("repeated checks read only the reviewed metadata and discard provider messages", async () => {
  await check({ state: "verified" });
  const modified = structuredClone(secretSync);
  delete modified.syncOptions.includeAllSubFolders;
  await check({ second: { secretSync: modified }, state: "verified" });
});

test("invalid scopes fail before session resolution", async () => {
  const inputs = ["", "null", "[]", "{}", null, plan,
    '{"projectId":"other",' + raw.slice(1), '{"project\\u0049d":"other",' + raw.slice(1),
    JSON.stringify({...plan, url:"https://other.test"}), JSON.stringify({...plan, projectId:plan.syncId})];
  for (const name of Object.keys(plan)) {
    for (const value of [undefined, null, false, [plan[name]], "", "../x", " padded ", "x".repeat(256)]) {
      inputs.push(JSON.stringify({ ...plan, [name]:value }));
    }
  }
  for (const input of inputs) await check({ input, calls: 0, credentials: 0 });
  for (const session of ["", "bad value", false, [], null]) await check({ session, calls: 0 });
});

test("invalid project or ambiguous environment stops after one request", async () => {
  for (const patch of [{id:id(7)}, {orgId:id(7)}, {name:"wrong"}, {environments:null},
    {environments:[environment,environment]}, {environments:[{...environment, name:"Other"}]},
    {environments:[{...environment, slug:"dev"}]}, {environments:[{...environment, id:id(7)}]},
    {environments:[environment, {...environment,slug:"dev"}]}]) {
    await check({ first:{project:{...project,...patch}}, calls:1 });
  }
  for (const first of [null, {}, { project:null }]) await check({ first, calls:1 });
});

for (const field of [
  "id","name","projectId","environment.id","environment.slug","environment.name",
  "folderId","folder.id","folder.path","connectionId","connection.id","connection.app","connection.name",
  "destination","destinationConfig.scriptId","destinationConfig.variableType","isAutoSyncEnabled",
  "includeAllSubFolders","syncOptions.disableSecretDeletion","syncOptions.syncNonSecretBindings",
  "syncOptions.initialSyncBehavior","syncStatus","lastSyncedAt",
]) test("reject changed or missing " + field, async () => {
  for (const value of [undefined,null,"wrong",0,1]) {
    const changed = structuredClone(secretSync);
    const [a,b] = field.split(".");
    if (b) changed[a][b] = value;
    else changed[a] = value;
    await check({ second:{secretSync:changed} });
  }
});

test("reject preview, remapping, recursive and stale success claims", async () => {
  for (const patch of [
    { destinationConfig:{...secretSync.destinationConfig, previewName:"stage"} },
    { syncOptions:{...secretSync.syncOptions, keySchema:"prefix"} },
    { syncOptions:{...secretSync.syncOptions, includeAllSubFolders:true} },
    { includeAllSubFolders:true }, { isAutoSyncEnabled:false }, { syncStatus:"pending" },
    { lastSyncedAt:"2024-02-30T00:00:00.000Z" }, { lastSyncedAt:"2999-01-01T00:00:00.000Z" },
    { lastSyncedAt:"0" }, { lastSyncedAt:"2025-01-01" },
  ]) await check({ second:{secretSync:{...secretSync,...patch}} });
});

test("empty, malformed, duplicate, oversized, denied and unavailable responses are terminal", async () => {
  for (const which of ["first","second"]) {
    for (const response of [new Error("private_marker"), new Response(null),
      new Response("private_marker", {status:403}), Response.redirect("https://other.test"),
      new Response("private_marker", {status:429}), new Response("{"), new Response("x".repeat(524289)),
      new Response('{"extra":1,"extra":2,'+JSON.stringify({project,secretSync}).slice(1))]) {
      await check({ [which]:response, calls:which === "first" ? 1 : 2 });
    }
  }
});

test("the job and current sync must agree", async () => {
  for (const lastSyncResult of ["failed", "pending", ["succeeded"], 1, undefined, null]) {
    await check({second:{secretSync:{...secretSync, lastSyncResult}}});
  }
  for (const lastSyncJobId of [null, undefined, [], 1, "", " ", "invalid\njob"]) {
    await check({second:{secretSync:{...secretSync, lastSyncJobId}}});
  }
});

test("require the whole production selection to be unambiguous", async () => {
  const staging = {id:id(9), name:"Staging", slug:"staging"};
  await check({first:{project:{...project, environments:[staging, environment]}}, state:"verified"});
  for (const extra of [null, {}, {...staging,id:null}, {...staging,slug:1}, {...staging,name:[]},
    {id:[environment.id],slug:["prod"]}, {...staging, slug:"prod"}, {...staging, id:environment.id}]) {
    await check({first:{project:{...project,environments:[environment,extra]}}, calls:1});
  }
});

test("strict byte limits and encoding apply even when relevant fields are valid", async () => {
  const padded = size => JSON.stringify({secretSync}).padEnd(size);
  await check({ second:new Response(padded(524288)), state:"verified" });
  await check({ second:new Response(padded(524289)) });
  const data = Buffer.from(JSON.stringify({secretSync}));
  data[data.indexOf("private_marker")] = 255;
  await check({second:new Response(data)});
  await check({second:Response.json({secretSync},{status:201})});
  const redirected = Response.json({secretSync});
  Object.defineProperty(redirected,"redirected",{value:true});
  await check({second:redirected});
  await check({input:raw.padEnd(4096),state:"verified"});
  await check({input:raw.padEnd(4097),credentials:0,calls:0});
  await check({input:[raw],credentials:0,calls:0});
});

test("reject unsafe paths and preserve nested object scope while parsing duplicate names", async () => {
  for (const value of [id(1)+"a","a"+id(1)]) {
    await check({input:JSON.stringify({...plan,organizationId:value}),credentials:0,calls:0});
  }
  await check({second:new Response('{"secretSync":'+JSON.stringify(secretSync)+',"secretSync":'+JSON.stringify(secretSync)+'}')});
  await check({second:{secretSync:{...secretSync,lastSyncedAt:"2025-01-01T00:00:00.000Zextra"}}});
  await check({second:{secretSync:{...secretSync,lastSyncedAt:[lastSyncedAt]}}});
  const details = { detail: { name: 1 }, other: { name: 2 } };
  const nested = { ...secretSync, lastSyncMessage: '{"extra":1,"extra":2}', ...details };
  await check({ second: { secretSync: nested }, state: "verified" });
  // New top-level fields require review. Nested metadata remains opaque.
  await check({ second: { secretSync, ...details } });
});

test("a failed project record stops the direct sync reader before its second request", async () => {
  await check({ first: { success: true, project: { ...project, error: "private_marker" } }, calls: 1 });
});

test("a failed sync cannot be certified by its historical success", async () => {
  await check({ second: { success: true, secretSync: { ...secretSync, success: false } } });
});

test("valid direct records tolerate opaque metadata and provider messages", async () => {
  const labels = { success: "false", error: "private_marker", nextPageToken: "unrelated" };
  await check({
    first: { project: { ...project, labels } },
    second: { secretSync: { ...secretSync, metadata: labels, lastSyncMessage: JSON.stringify(labels) } },
    state: "verified",
  });
});

test("stop before sync on absent or contradictory environment lifecycle evidence", async () => {
  for (const deletedEnvironments of [undefined, {}, null, [null], [{}], [{ id: 123 }], [{ id: "bad" }],
    [{ id: id(8), success: false }], [{ id: id(3), slug: "old" }]]) {
    await check({ first: { project: { ...project, deletedEnvironments } }, calls: 1 });
  }
  await check({ first: { project: { ...project, deletedEnvironments: [{ id: id(8), slug: "prod" }] } },
    state: "verified" });
});
