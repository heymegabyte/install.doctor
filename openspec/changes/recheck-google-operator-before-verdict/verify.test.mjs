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
  report = false, timeoutAt, account = good(iam), stdin = false, calls = sequence, expected = "verified", service = "unchecked" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "profile-check-"));
  try {
    const scope = join(dir, "input.json");
    const shim = join(dir, "shim.mjs");
    const trace = join(dir, "calls");
    writeFileSync(scope, JSON.stringify(plan));
    writeFileSync(shim, stub);
    const args = stdin ? ["--input-type=module", "-"] : [checker];
    const result = spawnSync(process.execPath, ["--import", shim, ...args, scope, ...(report ? ["--report-timeout"] : [])], {
      input: stdin ? readFileSync(checker) : undefined,
      env: {
        PATH: dir, HOME: dir, TRACE: trace,
        REPLIES: JSON.stringify({ config: configs, projects: [resource], iam: [account] }),
        NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE,
      },
      timeout: 5000, encoding: "utf8",
    });
    assert.equal(result.stderr, "");
    assert.deepEqual(JSON.parse(result.stdout), { project: expected, serviceAccount: service, ...(timeoutAt ? { timeoutAt } : {}) });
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

test("mixed operator result prevents the first resource read", () =>
  check({ configs: [good({ ...stable, success: false })], expected: "unverified", calls: ["config"] }));
test("mixed project result preserves the operator recheck but prevents IAM", () =>
  check({ resource: good({ ...project, errors: ["SENTINEL"] }), expected: "unverified",
    calls: sequence.slice(0, 3), stdin: true }));
test("incomplete account preserves only verified project evidence", () =>
  check({ account: good({ ...iam, nextPageToken: "SENTINEL" }), service: "unverified" }));
test("late profile error invalidates both earlier matches", () =>
  check({ configs: [good(stable), good(stable), good({ ...stable, error: "SENTINEL" })],
    expected: "unverified", stdin: true }));

for (const [label, record, expected] of [
  ["null profile", null, "unverified"],
  ["profile list", [stable], "unverified"],
  ["profile text", "SENTINEL", "unverified"],
  ["missing core", {}, "operator_account_mismatch"],
  ["null auth override", { core, auth: null }, "identity_override_present"],
  ["array endpoint override", { core, api_endpoint_overrides: [] }, "identity_override_present"],
]) test(label + " cannot identify the operator", () =>
  check({ configs: [good(record)], expected, calls: ["config"] }));

for (const [label, row] of [
  ["missing project", null],
  ["missing project parent", { ...project, parent: null }],
  ["different organization", { ...project, parent: { type: "organization", id: plan.parent.id } }],
  ["different parent ID", { ...project, parent: { ...plan.parent, id: "457" } }],
  ["inactive project", { ...project, lifecycleState: "DELETE_REQUESTED" }],
  ["rounded project number", { ...project, projectNumber: Number.MAX_SAFE_INTEGER + 1 }],
]) test(label + " stops before IAM", () =>
  check({ resource: good(row), expected: "scope_mismatch", calls: sequence.slice(0, 3) }));

test("exact numeric fields and explicitly enabled account preserve identity", () =>
  check({ resource: good({ ...project, projectNumber: 123456, parent: { ...plan.parent, id: 456 } }),
    account: good({ ...iam, uniqueId: 789, disabled: false }), service: "verified" }));
test("non-integer numeric syntax cannot round into an approved identity", () =>
  check({ account: { status: 0, stdout: JSON.stringify(iam).replace('"789"', '789.00000000000000001') },
    service: "scope_mismatch" }));
for (const [label, row] of [
  ["missing account", null], ["disabled account", { ...iam, disabled: true }],
  ["foreign project", { ...iam, projectId: "other-project" }],
  ["different account id", { ...iam, uniqueId: "780" }],
]) test(label + " leaves only the project verified", () =>
  check({ account: good(row), service: "scope_mismatch" }));

test("failed profile read without stderr stops before any resource", () =>
  check({ configs: [{ status: 1 }], expected: "unverified", calls: ["config"] }));

test("unexpected arguments and incomplete plans stop before the first operator read", t => {
  const dir = mkdtempSync(join(tmpdir(), "invalid-scope-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const scope = join(dir, "input.json");
  const shim = join(dir, "shim.mjs");
  const trace = join(dir, "calls");
  writeFileSync(shim, stub);
  writeFileSync(trace, "");
  for (const [review, extra] of [[plan, ["--unknown"]], [{ ...plan, parent: {} }, []]]) {
    writeFileSync(scope, JSON.stringify(review));
    const result = spawnSync(process.execPath, ["--import", shim, checker, scope, ...extra], {
      env: { PATH: dir, HOME: dir, TRACE: trace, REPLIES: "{}", NODE_V8_COVERAGE: process.env.NODE_V8_COVERAGE },
      timeout: 5000, encoding: "utf8",
    });
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, "Google credential preflight requires a valid reviewed scope file.\n");
    assert.equal(readFileSync(trace, "utf8"), "");
  }
});

const refresh = "There was a problem refreshing your current auth tokens: ";
const failed = stderr => ({ status: 1, stderr });
for (const [reason, expected] of [
  ["server_error: temporarily unavailable", "transient_failure"],
  ["temporarily_unavailable", "transient_failure"],
  ["HTTP Error 503: Service Unavailable", "transient_failure"],
  ["503 Server Error", "transient_failure"],
  ["HTTP/1.1 502 Bad Gateway", "transient_failure"],
  ["ETIMEDOUT", "transient_failure"],
  ["Read timed out.", "transient_failure"],
  ["Temporary failure in name resolution", "transient_failure"],
  ["Connection reset by peer", "transient_failure"],
  ["Reauthentication is needed.", "reauthentication_required"],
  ["reauth is required.", "reauthentication_required"],
  ["invalid_grant: Bad Request, error_subtype: invalid_rapt", "reauthentication_required"],
  ["invalid_grant: rapt_required", "reauthentication_required"],
  ["rapt_required", "unverified"],
  ["Reauthentication required.\nHTTP 503", "unverified"],
  ["Connection timed out.\nReauthentication is needed.", "unverified"],
  ["Reauthentication required. Connection refused.", "unverified"],
  ["Reauthentication required. Timeout", "unverified"],
  ["Reauthentication required. HTTP 403", "unverified"],
  ["Reauthentication not required.", "unverified"],
  ["Reauthentication required. Permission denied.", "unverified"],
  ["Reauthentication required.\nReauthentication is not required.", "unverified"],
  ["invalid_grant", "unverified"],
  ["reauthentication", "unverified"],
  ["Please run gcloud auth login.", "unverified"],
  ["", "unverified"],
]) {
  test("refresh diagnostic " + JSON.stringify(reason), () => check({
    resource: failed(refresh + reason + "\nPRIVATE_MARKER"),
    expected, calls: sequence.slice(0, 3),
  }));
}
for (const resource of [
  { status: null, signal: "SIGKILL", stderr: "Reauthentication required." },
  { ...failed("Reauthentication required."), signal: "SIGKILL" },
  { ...failed("Reauthentication required."), error: { code: "ENOBUFS" } },
  { status: 1 }, failed(["Reauthentication required."]), failed("Reauthentication required.\ufffd"),
]) {
  test("unusable CLI evidence " + JSON.stringify(resource), () =>
    check({ resource, expected: "unverified", calls: sequence.slice(0, 3) }));
}
test("IAM network failure preserves project evidence without retry", () =>
  check({ account: failed("HTTP 502"), service: "transient_failure" }));
test("profile conflict invalidates the interrupted resource diagnosis", () => check({
  configs: [good(stable), good({ core: { account: "other@example.test" } })],
  resource: failed("HTTP 503"), expected: "operator_account_mismatch", calls: sequence.slice(0, 3),
}));
for (const [message, expected] of [
  ["Reauthentication required.", "reauthentication_required"],
  ["server_error: temporarily unavailable", "transient_failure"],
  ["unclassified cause", "unverified"],
]) {
  test("standalone stdin refresh verdict " + expected, () => check({
    resource: failed(refresh + message), expected, stdin: true, calls: sequence.slice(0, 3),
  }));
}

for (const reason of [
  "HTTP/1.1 403 forbidden. Reauthentication is needed.",
  "403 Client Error: Forbidden. Reauthentication required.",
  "HTTP/2 401 Unauthorized. Reauthentication required.",
  "401 Client Error: Unauthorized. Reauthentication is needed.",
  "Reauthentication required. HTTP/1.1 401",
  "Reauthentication required. HTTP/2 403",
  "HTTP Error 401: Reauthentication required.",
  "HTTP Error 403: Reauthentication required.",
  "HTTP 401: Reauthentication required.",
  "401 Client Error: Reauthentication required.",
  "403 Client Error: Reauthentication required.",
  "401 Unauthorized: reauth is required.",
  "403 Forbidden: reauth is required.",
  "Reauthentication required. PERMISSION_DENIED",
  "HTTP/2 403. Connection reset by peer.",
  "401 Client Error. HTTP 503",
]) {
  test("mixed denial " + reason, () => check({
    resource: failed(refresh + reason), expected: "unverified", stdin: true, calls: sequence.slice(0, 3),
  }));
}
test("unrelated numeric identifier does not suppress an explicit challenge", () => check({
  resource: failed("Request 403: Reauthentication required."), expected: "reauthentication_required",
  calls: sequence.slice(0, 3),
}));

const quiet = "Reauthentication failed. cannot prompt during non-interactive execution.";
const command = "ERROR: (gcloud.projects.describe) ";
const guidance = "\nPlease run:\n\n  $ gcloud auth login\n\nto obtain new credentials.";
const accountHelp = "\n\nIf you have already logged in with a different account, run:\n\n" +
  "  $ gcloud config set account ACCOUNT\n\nto select an already authenticated account to use.";
for (const [name, diagnostic] of Object.entries({
  alone: quiet,
  wrapped: refresh + quiet,
  command: command + refresh + quiet + "\n",
  advice: refresh + quiet + guidance,
  complete: command + refresh + quiet + guidance + accountHelp + "\n",
  crlf: (command + refresh + quiet + guidance + "\n").replaceAll("\n", "\r\n"),
})) {
  test("quiet SDK challenge " + name, () => check({
    resource: failed(diagnostic), expected: "reauthentication_required",
    stdin: name === "crlf", calls: sequence.slice(0, 3),
  }));
}
for (const [name, diagnostic] of Object.entries({
  half: "Reauthentication failed.",
  prompt: "cannot prompt during non-interactive execution.",
  advice: refresh + guidance + accountHelp,
  generic: refresh + "invalid_grant",
  missingPeriod: quiet.slice(0, -1),
  quote: 'Example: "' + quiet + '"',
  negated: "Not " + quiet,
  priorWarning: "No such failure:\n" + quiet,
  unrelated: "The following error did not occur: " + refresh + quiet,
  suffix: quiet + " This is not a challenge.",
  denial: refresh + quiet + "\nHTTP/1.1 403 Forbidden",
  conflict: "401 Client Error: Unauthorized\n" + quiet,
  busy: quiet + " HTTP 503",
  network: "Connection timed out.\n" + refresh + quiet,
  server: command + refresh + quiet + guidance + "\nserver_error",
  repeated: quiet + "\n" + quiet,
})) {
  test("quiet SDK uncertain " + name, () => check({
    resource: failed(diagnostic), expected: "unverified", calls: sequence.slice(0, 3),
  }));
}

const killed = { status: null, signal: "SIGKILL", error: { code: "ETIMEDOUT" }, stderr: "private", stdout: "private" };
for (const stdin of [false, true]) {
  const basic = { stdin, report: true, expected: "unverified" };
  const prefix = stdin ? "stdin" : "standalone";
  test(prefix + " timeout reporting preserves success", () => check({ stdin, report: true, service: "verified" }));
  test(prefix + " timeout reporting is optional", () => check({
    ...basic, report: false, resource: killed, calls: sequence.slice(0, 3),
  }));
  test(prefix + " timeout on project read", () => check({
    ...basic, resource: killed, calls: sequence.slice(0, 3), timeoutAt: "projects",
  }));
  test(prefix + " timeout on service account read", () => check({
    ...basic, account: killed, expected: "verified", service: "unverified", timeoutAt: "iam",
  }));
  for (const index of [0, 1, 2]) {
    const configs = Array(index).fill(good(stable)).concat(killed);
    test(prefix + " timeout on operator check " + index, () => check({
      ...basic, configs, calls: sequence.slice(0, index * 2 + 1), timeoutAt: "config",
    }));
  }
  test(prefix + " timeout superseded by operator mismatch", () => check({
    ...basic, resource: killed, configs: [good(stable), good({ core: { account: "other@example.test" } })],
    expected: "operator_account_mismatch", calls: sequence.slice(0, 3),
  }));
}
for (const [label, patch] of [
  ["unrelated error", { error: { code: "ENOBUFS" } }],
  ["exit code", { status: 1 }],
  ["wrong signal", { signal: "SIGTERM" }],
  ["no signal", { signal: null }],
  ["missing error", { error: null }],
  ["message alone", { error: null, signal: null, status: 1, stderr: "HTTP 403 forbidden ETIMEDOUT" }],
]) {
  test("no local timeout from " + label, () => check({
    report: true, resource: { ...killed, ...patch }, expected: "unverified", calls: sequence.slice(0, 3),
  }));
}
for (const stdin of [false, true]) {
  const prefix = stdin ? "stdin" : "standalone";
  test(prefix + " IAM timeout superseded by operator mismatch", () => check({
    report: true, stdin, account: killed, expected: "operator_account_mismatch",
    configs: [good(stable), good(stable), good({ core: { account: "other@example.test" } })],
  }));
  test(prefix + " configuration timeout supersedes timed-out resource", () => check({
    report: true, stdin, account: killed, expected: "unverified", timeoutAt: "config",
    configs: [good(stable), good(stable), killed],
  }));
}
