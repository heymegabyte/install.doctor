import assert from "node:assert/strict";
import { stageWorkerOAuthSecrets } from "../../../scripts/stage-worker-oauth-secrets.mjs";

const plan = {
  accountId: "a".repeat(32), worker: "fixture-worker", origin: "https://fixture.example",
  approvalId: "1b0165d4-f4b5-4f51-90a5-7087020caa31",
  activeVersion: "28360d2e-be25-46f4-b5fa-5fa550f694a0",
  authDatabaseId: "36a47a61-2a9b-4d06-9838-b5c9d19da29a",
  callbacks: {
    google: "https://fixture.example/api/auth/callback/google",
    github: "https://fixture.example/api/auth/callback/github",
  },
};
const token = "fixture-provider-token";
const secrets = {
  BETTER_AUTH_SECRET: "x".repeat(32),
  GOOGLE_CLIENT_ID: "fixture-google-id",
  GOOGLE_CLIENT_SECRET: "fixture-google-secret",
  GITHUB_CLIENT_ID: "fixture-github-id",
  GITHUB_CLIENT_SECRET: "fixture-github-secret",
};
const nextId = "0a20fcc1-75ec-4430-bdda-a03daa3e5401";

function fixture({ loseResponse = false, concurrentVersion = false, wrongDb = false, authOn = false } = {}) {
  const base = {
    id: plan.activeVersion,
    number: 10,
    env: {
      AUTH_DB: { type: "d1", database_id: wrongDb ? nextId : plan.authDatabaseId },
      ...(authOn ? { ACCOUNT_AUTH_ENABLED: { type: "plain_text", text: "true" } } : {}),
    },
  };
  let latest = base;
  const calls = [];
  const transport = async (address, options) => {
    const url = new URL(address);
    assert.equal(url.origin, "https://api.cloudflare.com");
    assert.equal(options.headers.authorization, `Bearer ${token}`);
    assert.equal(options.redirect, "error");
    calls.push(options.method);
    let result;
    if (url.pathname.endsWith("/deployments")) {
      assert.equal(options.method, "GET");
      result = { deployments: [{ created_on: "2026-12-12T00:00:00Z", versions: [{ percentage: 100, version_id: plan.activeVersion }] }] };
    } else if (url.pathname.endsWith("/" + plan.activeVersion)) {
      result = base;
    } else {
      assert.ok(url.pathname.endsWith("/" + plan.worker + "/versions/latest"));
      if (options.method === "PATCH") {
        assert.equal(options.headers["content-type"], "application/merge-patch+json");
        const patch = JSON.parse(options.body);
        assert.deepEqual(patch.env, Object.fromEntries(Object.entries(secrets).map(([key, text]) => [key, { type: "secret_text", text }])));
        latest = { id: nextId, number: concurrentVersion ? 12 : 11, annotations: patch.annotations,
          env: { ...base.env, ...Object.fromEntries(Object.keys(secrets).map(key => [key, { type: "secret_text" }])) } };
        if (loseResponse) throw new Error("response lost");
      }
      result = latest;
    }
    return Response.json({ success: true, result });
  };
  return { transport, calls };
}

const dryRun = fixture();
assert.deepEqual(await stageWorkerOAuthSecrets(plan, { token, transport: dryRun.transport }), {
  state: "preflight_passed", activeVersion: plan.activeVersion,
});
assert.deepEqual(dryRun.calls, ["GET", "GET", "GET"]);
const { approvalId: _approvalId, ...draftPlan } = plan;
const draft = fixture();
assert.equal((await stageWorkerOAuthSecrets(draftPlan, { token, transport: draft.transport })).state, "preflight_passed");
const unstaged = fixture();
assert.equal((await stageWorkerOAuthSecrets(draftPlan, { token, secrets, apply: true, transport: unstaged.transport })).state, "approval_reference_required");
assert.deepEqual(unstaged.calls, []);
const stage = fixture({ loseResponse: true });
const options = { token, secrets, apply: true, transport: stage.transport };
assert.deepEqual(await stageWorkerOAuthSecrets(plan, options), { state: "reconcile_before_retry", phase: "stage_version", httpStatus: undefined });
assert.deepEqual(await stageWorkerOAuthSecrets(plan, options), { state: "staged", version: nextId, deployment: "unchanged" });
assert.equal(stage.calls.filter(method => method === "PATCH").length, 1);
for (const flags of [{ wrongDb: true }, { authOn: true }]) {
  const blocked = fixture(flags);
  assert.equal((await stageWorkerOAuthSecrets(plan, { ...options, transport: blocked.transport })).state, "binding_scope_mismatch");
  assert.ok(!blocked.calls.includes("PATCH"));
}
const concurrent = fixture({ concurrentVersion: true });
assert.equal((await stageWorkerOAuthSecrets(plan, { ...options, transport: concurrent.transport })).state, "reconcile_before_retry");
assert.equal((await stageWorkerOAuthSecrets(plan, { ...options, transport: concurrent.transport })).state, "latest_version_mismatch");
assert.equal(concurrent.calls.filter(method => method === "PATCH").length, 1);
const denied = await stageWorkerOAuthSecrets(draftPlan, { token, transport: async () =>
  Response.json({ message: "synthetic provider detail" }, { status: 403 }) });
assert.deepEqual(denied, { state: "provider_unverified", phase: "active_deployment", httpStatus: 403 });
const badScope = fixture();
assert.equal((await stageWorkerOAuthSecrets({ ...plan, callbacks: { ...plan.callbacks, google: "https://other.example/api/auth/callback/google" } },
  { ...options, transport: badScope.transport })).state, "configuration_unverified");
assert.deepEqual(badScope.calls, []);
console.log("Verified preflight, scoped staging, lost acknowledgement recovery, and concurrent version rejection.");
