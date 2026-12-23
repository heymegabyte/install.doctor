import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const checker = fileURLToPath(new URL("../../../scripts/check-google-credential-scope.mjs", import.meta.url));
const scope = {
  operatorAccount: "reviewer@example.test", projectId: "sample-site", projectNumber: "123456",
  parent: { type: "folder", id: "123" },
  serviceAccount: { email: "reader@sample-site.iam.gserviceaccount.com", uniqueId: "987654321012345678901" },
};
const poolName = "projects/123456/locations/global/workloadIdentityPools/site-pool";
const name = poolName + "/providers/site-issuer";
const trust = {
  projectId: scope.projectId, projectNumber: scope.projectNumber, serviceAccountId: scope.serviceAccount.uniqueId,
  poolId: "site-pool", providerId: "site-issuer", issuer: "https://issuer.example.test",
  audience: "https://iam.googleapis.com/" + name, subject: "workload:immutable-42",
};
const provider = {
  name, state: "ACTIVE", disabled: false,
  attributeMapping: { "google.subject": "assertion.sub" },
  attributeCondition: "assertion.sub == 'workload:immutable-42'",
  oidc: { issuerUri: trust.issuer, allowedAudiences: [trust.audience] },
};
const principal = "principal://iam.googleapis.com/" + poolName + "/subject/" + trust.subject;
const binding = { role: "roles/iam.workloadIdentityUser", members: [principal] };
const config = { core: { account: scope.operatorAccount } };
const resources = [
  { projectNumber: scope.projectNumber, projectId: scope.projectId, parent: scope.parent, lifecycleState: "ACTIVE" },
  { ...scope.serviceAccount, projectId: scope.projectId },
  { name: poolName, state: "ACTIVE" }, [provider], { bindings: [binding] },
];

const mock = `
import child from "node:child_process";
import { appendFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const rows = JSON.parse(process.env.ROWS);
child.spawnSync = (cmd, args, options) => {
  appendFileSync(process.env.TRACE, JSON.stringify([cmd, args, options.timeout]) + "\\n");
  return rows.shift();
};
syncBuiltinESMExports();
`;

function run({ edit = () => {}, result = "metadata_mismatch", stop = 11, stdin = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "direct-binding-"));
  try {
    const review = structuredClone(trust);
    const rows = [config, ...resources.flatMap(row => [row, config])]
      .map(row => ({ status: 0, stdout: JSON.stringify(row) }));
    edit(review, rows);
    const shim = join(dir, "shim.mjs");
    const trace = join(dir, "trace");
    writeFileSync(shim, mock);
    writeFileSync(trace, "");
    writeFileSync(join(dir, "scope"), JSON.stringify(scope));
    writeFileSync(join(dir, "trust"), JSON.stringify(review));
    const cli = stdin ? ["--input-type=module", "-"] : [checker];
    const got = spawnSync(process.execPath, ["--import", shim, ...cli, "scope", "--federation", "trust"], {
      cwd: dir, encoding: "utf8", timeout: 8000,
      env: { PATH: dir, HOME: dir, TRACE: trace, ROWS: JSON.stringify(rows), NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE },
      input: stdin ? readFileSync(checker) : undefined,
    });
    assert.equal(got.status, result === "invalid" ? 2 : result === "direct_binding_matched" ? 0 : 1);
    assert.doesNotMatch(got.stdout + got.stderr, /immutable|site-pool|issuer|SENTINEL|reviewer|987654/);
    if (result === "invalid") assert.equal(got.stdout, "");
    else {
      const receipt = JSON.parse(got.stdout);
      assert.equal(receipt.federation, result);
      assert.equal(receipt.workloadAccess, "unchecked");
      assert.equal(got.stderr, "");
    }
    const calls = readFileSync(trace, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line));
    assert.equal(calls.length, stop);
    for (const [index, [command, args, timeout]] of calls.entries()) {
      assert.equal(command, "gcloud");
      assert.equal(timeout, index % 2 ? 15000 : 5000);
      const flags = args.indexOf("--format");
      assert.equal(flags, args.length - 3);
      assert.equal(args.at(-1), "--quiet");
      if (index % 2 === 0) assert.deepEqual(args.slice(0, flags), ["config", "list"]);
      else {
        assert.deepEqual(args.slice(flags - 2, flags), ["--account", scope.operatorAccount]);
        if (index >= 5) {
          const projections = {
            5: "json(name,state,disabled)",
            7: "json(name,state,disabled,attributeMapping,attributeCondition,oidc.issuerUri,oidc.allowedAudiences)",
            9: "json(bindings)",
          };
          assert.equal(args[flags + 1], projections[index]);
          const expected = {
            5: ["iam", "workload-identity-pools", "describe", trust.poolId, "--location=global"],
            7: ["iam", "workload-identity-pools", "providers", "list", "--workload-identity-pool=" + trust.poolId,
              "--location=global", "--limit=2"],
            9: ["iam", "service-accounts", "get-iam-policy", trust.serviceAccountId],
          };
          assert.deepEqual(args.slice(0, flags - 2), [...expected[index], "--project", scope.projectId]);
        }
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

for (const stdin of [false, true]) test("matching direct trust via " + (stdin ? "stdin" : "file"),
  () => run({ stdin, result: "direct_binding_matched" }));
for (const [field, bad] of Object.entries({
  projectId: "wrong-id", projectNumber: "456", serviceAccountId: "42", poolId: "--override",
  providerId: "bad/name", issuer: "https://user@issuer.example.test", subject: "wild*card",
  audience: "https://example.test", extra: "unexpected",
})) {
  test("reject review " + field, () => run({
    edit: review => { review[field] = bad; }, stop: 0, result: "invalid",
  }));
}
function change(index, value) {
  return (_, rows) => { rows[index].stdout = JSON.stringify(value); };
}
for (const [label, value] of Object.entries({
  missing: null, disabled: { ...resources[2], disabled: true }, inactive: { ...resources[2], state: "DELETED" },
  sibling: { ...resources[2], name: poolName + "2" },
})) test("pool " + label, () => run({ edit: change(5, value), stop: 7 }));
for (const [label, value] of Object.entries({
  absent: [], additional: [provider, provider], deleted: [{ ...provider, state: "DELETED" }],
  disabled: [{ ...provider, disabled: true }], name: [{ ...provider, name: name + "2" }],
  issuer: [{ ...provider, oidc: { ...provider.oidc, issuerUri: "https://other.example.test" } }],
  audience: [{ ...provider, oidc: { ...provider.oidc, allowedAudiences: ["other"] } }],
  extraAudience: [{ ...provider, oidc: { ...provider.oidc, allowedAudiences: [trust.audience, "other"] } }],
  mapping: [{ ...provider, attributeMapping: { "google.subject": "assertion.email" } }],
  condition: [{ ...provider, attributeCondition: "true" }],
  extraClaim: [{ ...provider, attributeMapping: { ...provider.attributeMapping, "google.groups": "assertion.groups" } }],
  noOidc: [{ ...provider, oidc: null }],
})) test("provider " + label, () => run({ edit: change(7, value), stop: 9 }));
for (const [label, bindings] of Object.entries({
  missing: [], unexpected: [binding, binding], wrongRole: [{ ...binding, role: "roles/iam.serviceAccountTokenCreator" }],
  conditional: [{ ...binding, condition: { expression: "true" } }],
  extraMember: [{ ...binding, members: [principal, "allUsers"] }],
  differentSubject: [{ ...binding, members: [principal + "2"] }],
  wrongPool: [{ ...binding, members: [principal.replace("site-pool", "test-pool")] }],
  wildcard: [{ ...binding, members: ["principalSet://iam.googleapis.com/" + poolName + "/*"] }],
})) test("binding " + label, () => run({ edit: change(9, { bindings }) }));
for (const index of [5, 7, 9]) {
  test("drift after read " + index, () => run({ edit: change(index + 1, {}), stop: index + 2, result: "unchecked" }));
  test("malformed read " + index, () => run({
    edit: (_, rows) => { rows[index].stdout = '{"x":3,"x":2}'; }, stop: index + 2, result: "unverified",
  }));
  test("reauth read " + index, () => run({
    edit: (_, rows) => { rows[index] = { status: 1, stderr: "reauthentication required SENTINEL" }; },
    stop: index + 2, result: "reauthentication_required",
  }));
}
test("wrong account halts before pool", () => run({ edit: change(3, {}), stop: 5, result: "unchecked" }));

for (const field of Object.keys(trust)) test("reject substituted review key " + field, () => run({
  edit: review => { delete review[field]; review.unexpected = "extra"; }, stop: 0, result: "invalid",
}));
for (const [field, value] of [
  ["issuer", "https://issuer.example.test/../moved"], ["issuer", "https://."],
  ["issuer", "https://issuer.example.test?q=extra"], ["poolId", 12345], ["subject", ".."],
  ["subject", "current/user"], ["subject", "name' || true"], ["providerId", "gcp-reserved"],
]) test("invalid review value " + field + " " + value, () => run({
  edit: review => { review[field] = value; }, result: "invalid", stop: 0,
}));

function addEvidence(index, evidence) {
  return (_, rows) => {
    const value = JSON.parse(rows[index].stdout);
    Object.assign(Array.isArray(value) ? value[0] : value, evidence);
    rows[index].stdout = JSON.stringify(value);
  };
}

for (const [index, stage] of [
  "initial operator", "project", "operator after project", "service account", "operator after account",
  "pool", "operator after pool", "provider", "operator after provider", "policy", "operator after policy",
].entries()) {
  test("zero-exit error cannot establish " + stage, () => run({
    edit: addEvidence(index, { error: { message: "SENTINEL" } }),
    stop: index + (index % 2 ? 2 : 1),
    result: [5, 7, 9].includes(index) ? "unverified" : "unchecked",
  }));
}

for (const [caseIndex, evidence] of [
  { success: false }, { success: 1 }, { success: null }, { error: false },
  { errors: ["SENTINEL"] }, { errors: {} }, { unreachable: ["SENTINEL"] }, { unreachable: "SENTINEL" },
  { nextPageToken: "SENTINEL" }, { next_page_token: "SENTINEL" }, { nextPageToken: 0 },
  { hasMore: true }, { hasMore: "false" },
].entries()) {
  test("incomplete policy " + Object.keys(evidence)[0] + " case " + caseIndex, () => run({
    edit: addEvidence(9, evidence), stdin: true, result: "unverified",
  }));
}

test("incomplete nested provider configuration stops before policy", () => run({
  edit: change(7, [{ ...provider, oidc: { ...provider.oidc, errors: ["SENTINEL"] } }]),
  stop: 9, result: "unverified",
}));

for (const stdin of [false, true]) test("empty diagnostics and complete pages, stdin=" + stdin, () => run({
  edit: (_, rows) => {
    for (const index of rows.keys()) {
      addEvidence(index, { success: true, error: null, errors: [], unreachable: [],
        nextPageToken: "", next_page_token: null, hasMore: false })(_, rows);
    }
  }, stdin, result: "direct_binding_matched",
}));

test("arbitrary project labels do not describe command status", () => run({
  edit: addEvidence(1, { labels: { error: "text", success: "not-a-boolean", errors: "text",
    nextPageToken: "SENTINEL", unreachable: "label" } }), result: "direct_binding_matched",
}));

test("a failure on the selected project parent stops before IAM", () => run({
  edit: addEvidence(1, { parent: { ...scope.parent, error: "SENTINEL" } }),
  result: "unchecked", stop: 3,
}));
test("a failure in the core operator record stops immediately", () => run({
  edit: change(0, { core: { ...config.core, errors: ["SENTINEL"] } }),
  result: "unchecked", stop: 1,
}));
