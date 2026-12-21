import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const checker = fileURLToPath(new URL("../../../scripts/check-google-credential-scope.mjs", import.meta.url));
const plan = {
  operatorAccount: "reviewer@example.test",
  projectId: "sample-site",
  projectNumber: "123456",
  parent: { type: "folder", id: "456" },
  serviceAccount: { email: "reader@sample-site.iam.gserviceaccount.com", uniqueId: "789" },
};
const core = { account: plan.operatorAccount };
const stable = { core, auth: {}, api_endpoint_overrides: {} };
const project = { projectId: plan.projectId, projectNumber: plan.projectNumber, parent: plan.parent, lifecycleState: "ACTIVE" };
const iam = { ...plan.serviceAccount, projectId: plan.projectId };
const interrupted = { status: null, stderr: "synthetic interruption" };
const good = row => ({ status: 0, stdout: JSON.stringify(row) });
const sequence = ["config", "projects", "config", "iam", "config"];

// Stub only the checker's child process. There is no executable on its PATH.
const stub = `
import child from "node:child_process";
import { appendFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const replies = JSON.parse(process.env.REPLIES);
child.spawnSync = (command, args, options) => {
  const entry = [command, args[0], args.includes("--account"), options.timeout, options.killSignal];
  appendFileSync(process.env.TRACE, JSON.stringify(entry) + "\\n");
  return replies[args[0]].shift();
};
syncBuiltinESMExports();
`;

function check({ configs = [good(stable), good(stable), good(stable)], resource = good(project),
  account = good(iam), stdin = false, calls = sequence, expected = "verified", service = "unchecked" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "profile-check-"));
  try {
    const scope = join(dir, "input.json");
    const shim = join(dir, "shim.mjs");
    const trace = join(dir, "calls");
    writeFileSync(scope, JSON.stringify(plan));
    writeFileSync(shim, stub);
    const args = stdin ? ["--input-type=module", "-"] : [checker];
    const result = spawnSync(process.execPath, ["--import", shim, ...args, scope], {
      input: stdin ? readFileSync(checker) : undefined,
      env: {
        PATH: dir, HOME: dir, TRACE: trace,
        REPLIES: JSON.stringify({ config: configs, projects: [resource], iam: [account] }),
        NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE,
      },
      timeout: 5000, encoding: "utf8",
    });
    assert.equal(result.stderr, "");
    assert.deepEqual(JSON.parse(result.stdout), { project: expected, serviceAccount: service });
    assert.equal(result.status, expected === "verified" && service === "verified" ? 0 : 1);
    const log = readFileSync(trace, "utf8").trim().split("\n").map(line => JSON.parse(line));
    assert.deepEqual(log.map(row => row[1]), calls);
    for (const [command, kind, forced, timeout, signal] of log) {
      assert.equal(command, "gcloud");
      assert.equal(forced, kind !== "config");
      assert.equal(timeout, kind === "config" ? 5000 : 15000);
      assert.equal(signal, "SIGKILL");
    }
    assert.ok(log.reduce((sum, row) => sum + row[3], 0) < 52000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("standalone stable scope", () => check({ service: "verified" }));
test("single blob launcher stable scope", () => check({ stdin: true, service: "verified" }));
for (const [phase, index] of [["project", 1], ["IAM", 2]]) {
  for (const [label, reply, expected] of [
    ["operator", good({ core: { account: "other@example.test" } }), "operator_account_mismatch"],
    ["impersonation", good({ core, auth: { impersonate_service_account: "synthetic" } }), "identity_override_present"],
    ["endpoint", good({ core, api_endpoint_overrides: { iam: "https://example.invalid" } }), "identity_override_present"],
    ["duplicate", { status: 0, stdout: '{"auth":{"override":true},"\\u0061uth":{},"core":' + JSON.stringify(core) + '}' }, "unverified"],
    ["timeout", interrupted, "unverified"],
    ["invalid section", good({ core, auth: [] }), "identity_override_present"],
    ["malformed", { status: 0, stdout: "{" }, "unverified"],
    ["reauth", { status: 1, stderr: "reauthentication required" }, "reauthentication_required"],
  ]) {
    test(phase + " followed by " + label, () => {
      const configs = [good(stable), good(stable), good(stable)];
      configs[index] = reply;
      check({ configs, expected, calls: sequence.slice(0, index * 2 + 1) });
    });
  }
}
test("failed project still checks profile and stops before IAM", () =>
  check({ resource: interrupted, expected: "unverified", calls: sequence.slice(0, 3) }));
test("stable scope preserves partial IAM failure", () => check({ account: interrupted, service: "unverified" }));
test("failed IAM plus profile loss invalidates prior project evidence", () =>
  check({ configs: [good(stable), good(stable), interrupted], account: interrupted, expected: "unverified" }));
