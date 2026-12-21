import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const temp = mkdtempSync(join(tmpdir(), "google-scope-"));
const probe = fileURLToPath(new URL("../../../scripts/check-google-credential-scope.mjs", import.meta.url));
const planPath = join(temp, "scope.json");
const stub = `#!/usr/bin/env node
const args = process.argv.slice(2);
const operator = ["--account", "operator@example.test", "--format"];
const expected = {
  config: ["config","list","--format","json(core.account,auth,api_endpoint_overrides)","--quiet"],
  projects: ["projects","describe","fixture-project",...operator,"json(projectId,projectNumber,parent,lifecycleState)","--quiet"],
  iam: ["iam","service-accounts","describe","bootstrap@fixture-project.iam.gserviceaccount.com","--project","fixture-project",...operator,"json(email,uniqueId,projectId,disabled)","--quiet"],
};
if (process.env.SCOPE_FIXTURE !== "never-call" &&
    (process.env.CLOUDSDK_CORE_DISABLE_PROMPTS !== "1" || JSON.stringify(args) !== JSON.stringify(expected[args[0]]))) process.exit(11);
const selected = args.includes("--account") ? args[args.indexOf("--account") + 1] : undefined;
if (args[0] !== "config" && selected !== "operator@example.test") process.exit(7);
if (process.env.CLOUDSDK_AUTH_ACCESS_TOKEN || process.env.CLOUDSDK_API_ENDPOINT_OVERRIDES_IAM) process.exit(8);
const mode = process.env.SCOPE_FIXTURE;
if (mode === "preserve-config" && process.env.CLOUDSDK_CONFIG !== process.env.EXPECTED_CONFIG) process.exit(10);
if (mode === "never-call") {
  require("node:fs").writeFileSync(process.env.CALL_MARKER, "unexpected");
  process.exit(9);
}
if (mode === "malformed-json") {
  console.log("SYNTHETIC_PRIVATE_SENTINEL");
  process.exit(0);
}
if (["bad-config", "null-config", "scalar-config", "missing-core"].includes(mode)) {
  console.log(JSON.stringify({ "bad-config": [], "null-config": null, "scalar-config": "unexpected", "missing-core": {} }[mode]));
  process.exit(0);
}
if ((mode === "project-unavailable" && args[0] === "projects") ||
    (mode === "account-unavailable" && args[0] === "iam")) {
  console.error("unavailable SYNTHETIC_PRIVATE_SENTINEL");
  process.exit(1);
}
if (mode === "reauth") {
  console.error("reauthentication required SYNTHETIC_PRIVATE_SENTINEL");
  process.exit(1);
}
const ambiguous = {
  "duplicate-auth": ["config", '{"core":{"account":"operator@example.test"},"auth":{"impersonate_service_account":"SYNTHETIC_PRIVATE_SENTINEL"},"\\\\u0061uth":{}}'],
  "duplicate-id": ["projects", '{"projectId":"fixture-project","projectNumber":1,"projectNumber":"123456","lifecycleState":"ACTIVE","parent":{"type":"folder","id":"78"}}'],
  "duplicate-status": ["iam", '{"projectId":"fixture-project","email":"bootstrap@fixture-project.iam.gserviceaccount.com","uniqueId":"123456789012345680000","disabled":true,"disabled":false}'],
};
if (ambiguous[mode]?.[0] === args[0]) {
  console.log(ambiguous[mode][1]);
  process.exit(0);
}
if (args[0] === "config") {
  const rows = {
    "siblings": { records: [{ name: '}:{"auth":' }, { name: 'b' }] },
    "empty-overrides": { auth: {}, api_endpoint_overrides: {} },
    "null-overrides": { auth: null },
    "scalar-overrides": { auth: false },
    "array-overrides": { api_endpoint_overrides: [] },
    "configured-impersonation": {auth: {impersonate_service_account: "SYNTHETIC_PRIVATE_SENTINEL"}},
    "configured-endpoint": {api_endpoint_overrides: {iam: "SYNTHETIC_PRIVATE_SENTINEL"}},
  };
  console.log(JSON.stringify({core: {account: selected ?? (mode === "wrong-operator" ? "other@example.test" : "operator@example.test")}, ...rows[mode]}));
  process.exit(0);
}
if ((mode === "null-project" && args[0] === "projects") || (mode === "null-account" && args[0] === "iam")) {
  console.log("null");
  process.exit(0);
}
if (args[0] === "projects") {
  console.log(JSON.stringify({
    projectId: mode === "wrong-project" ? "elsewhere" : "fixture-project",
    projectNumber: mode === "fraction-project" ? "NUMBER" : mode === "wrong-number" ? "654321" : "123456",
    lifecycleState: mode === "inactive" ? "DELETE_REQUESTED" : "ACTIVE",
    parent: mode === "missing-parent" ? undefined : { type: ["wrong-type", "organization"].includes(mode) ? "organization" : "folder", id: mode === "fraction-parent" ? "NUMBER" : mode === "wrong-parent" ? "89" : "78" },
  }).replace('"NUMBER"', mode === "fraction-project" ? "123456.0000000000001" : "78.000000000000000001"));
} else {
  console.log(JSON.stringify({
    email: mode === "wrong-email" ? "other@fixture-project.iam.gserviceaccount.com" : "bootstrap@fixture-project.iam.gserviceaccount.com",
    projectId: mode === "wrong-owner" ? "elsewhere" : "fixture-project",
    uniqueId: mode === "wrong-account" ? "654" :
      mode === "rounded-account" ? "NUMERIC_ID" : mode === "exponent-account" ? "EXPONENT_ID" : "123456789012345680000",
    disabled: mode === "omitted-status" ? undefined :
      mode === "string-status" ? "true" : mode === "null-status" ? null : mode === "disabled",
  }).replace('"NUMERIC_ID"', "123456789012345678901").replace('"EXPONENT_ID"', "123e1"));
}
`;
try {
  writeFileSync(join(temp, "gcloud"), stub, { mode: 0o700 });
  const plan = {
    operatorAccount: "operator@example.test", projectId: "fixture-project", projectNumber: "123456",
    parent: { type: "folder", id: "78" },
    serviceAccount: { email: "bootstrap@fixture-project.iam.gserviceaccount.com", uniqueId: "123456789012345680000" },
  };
  writeFileSync(planPath, JSON.stringify(plan), { mode: 0o600 });
  for (const [mode, project, serviceAccount] of [
    ["ok", "verified", "verified"],
    ["organization", "verified", "verified"],
    ["omitted-status", "verified", "verified"],
    ["string-status", "verified", "scope_mismatch"],
    ["null-status", "verified", "scope_mismatch"],
    ["reauth", "reauthentication_required", "unchecked"],
    ["fraction-project", "scope_mismatch", "unchecked"],
    ["fraction-parent", "scope_mismatch", "unchecked"],
    ["exponent-account", "verified", "scope_mismatch"],
    ["duplicate-auth", "unverified", "unchecked"],
    ["duplicate-id", "unverified", "unchecked"],
    ["duplicate-status", "verified", "unverified"],
    ["siblings", "verified", "verified"],
    ["wrong-operator", "operator_account_mismatch", "unchecked"],
    ["configured-impersonation", "identity_override_present", "unchecked"],
    ["configured-endpoint", "identity_override_present", "unchecked"],
    ["malformed-json", "unverified", "unchecked"],
    ["preserve-config", "verified", "verified"],
    ["empty-overrides", "verified", "verified"],
    ["null-overrides", "identity_override_present", "unchecked"],
    ["scalar-overrides", "identity_override_present", "unchecked"],
    ["array-overrides", "identity_override_present", "unchecked"],
    ["null-config", "unverified", "unchecked"],
    ["scalar-config", "unverified", "unchecked"],
    ["missing-core", "operator_account_mismatch", "unchecked"],
    ["null-project", "scope_mismatch", "unchecked"],
    ["missing-parent", "scope_mismatch", "unchecked"],
    ["null-account", "verified", "scope_mismatch"],
    ["zero-number-mismatch", "scope_mismatch", "unchecked"],
    ["bad-config", "unverified", "unchecked"],
    ["project-unavailable", "unverified", "unchecked"],
    ["account-unavailable", "verified", "unverified"],
    ["missing-cli", "unverified", "unchecked"],
    ["wrong-project", "scope_mismatch", "unchecked"],
    ["wrong-number", "scope_mismatch", "unchecked"],
    ["wrong-type", "scope_mismatch", "unchecked"],
    ["inactive", "scope_mismatch", "unchecked"],
    ["wrong-owner", "verified", "scope_mismatch"],
    ["wrong-email", "verified", "scope_mismatch"],
    ["wrong-parent", "scope_mismatch", "unchecked"],
    ["wrong-account", "verified", "scope_mismatch"],
    ["rounded-account", "verified", "scope_mismatch"],
    ["disabled", "verified", "scope_mismatch"],
  ]) {
    const reviewed = mode === "exponent-account" ? { ...plan, serviceAccount: { ...plan.serviceAccount, uniqueId: "1230" } } : mode === "organization"
      ? { ...plan, projectNumber: 123456, parent: { type: "organization", id: 78 } }
      : mode === "zero-number-mismatch" ? { ...plan, projectNumber: 0 } : plan;
    writeFileSync(planPath, JSON.stringify(reviewed));
    const result = spawnSync(process.execPath, [probe, planPath], {
      encoding: "utf8",
      env: {
        ...process.env, PATH: mode === "missing-cli" ? join(temp, "empty") : temp + delimiter + process.env.PATH, SCOPE_FIXTURE: mode,
        CLOUDSDK_CONFIG: temp, EXPECTED_CONFIG: temp,
        CLOUDSDK_AUTH_ACCESS_TOKEN: "SYNTHETIC_PRIVATE_SENTINEL",
        CLOUDSDK_API_ENDPOINT_OVERRIDES_IAM: "SYNTHETIC_PRIVATE_SENTINEL",
      },
    });
    assert.equal(result.status, serviceAccount === "verified" ? 0 : 1, mode);
    assert.deepEqual(JSON.parse(result.stdout), { project, serviceAccount }, mode);
    assert.doesNotMatch(result.stdout + result.stderr, /SYNTHETIC_PRIVATE_SENTINEL/);
  }
  const marker = join(temp, "unexpected-call");
  for (const [label, input, extraEnv = {}, extraArgs = []] of [
    ["named profile", plan, { CLOUDSDK_ACTIVE_CONFIG_NAME: "alternate" }],
    ["extra argument", plan, {}, ["unexpected.json"]],
    ["unknown field", { ...plan, operator: "operator@example.test" }],
    ["extra parent", { ...plan, parent: { ...plan.parent, organization: "other" } }],
    ["extra account", { ...plan, serviceAccount: { ...plan.serviceAccount, name: "other" } }],
    ["operator flag", { ...plan, operatorAccount: "--account=operator@example.test" }],
    ...["--test", "small", "1first", "end-in-", "Uppercase", "a".repeat(31), "user.name"].map(id => [
      "invalid service account local part", { ...plan, serviceAccount: {
        ...plan.serviceAccount, email: id + "@fixture-project.iam.gserviceaccount.com",
      } },
    ]),
    ["duplicate plan", JSON.stringify(plan).replace('{"operatorAccount"', '{"operatorAccount":"other@example.test","\\u006fperatorAccount"')],
    ["operator with prefix", { ...plan, operatorAccount: " example@example.test" }],
    ["operator with suffix", { ...plan, operatorAccount: "operator@example.test " }],
    ["invalid number prefix", { ...plan, projectNumber: "bad123456" }],
    ["invalid operator", { ...plan, operatorAccount: "not-an-email" }],
    ["invalid project", { ...plan, projectId: "bad_project", serviceAccount: {
      ...plan.serviceAccount, email: "bootstrap@bad_project.iam.gserviceaccount.com",
    } }],
    ["invalid project number", { ...plan, projectNumber: "123abc" }],
    ["invalid parent type", { ...plan, parent: { ...plan.parent, type: "project" } }],
    ["invalid service email", { ...plan, serviceAccount: {
      ...plan.serviceAccount, email: "@fixture-project.iam.gserviceaccount.com",
    } }],
    ["array project", { ...plan, projectId: [plan.projectId] }],
    ["array operator", { ...plan, operatorAccount: [plan.operatorAccount] }],
    ["array account", { ...plan, serviceAccount: { ...plan.serviceAccount, email: [plan.serviceAccount.email] } }],
    ["array id", { ...plan, serviceAccount: { ...plan.serviceAccount, uniqueId: [plan.serviceAccount.uniqueId] } }],
    ["wrong domain", { ...plan, serviceAccount: { ...plan.serviceAccount, email: "operator@example.test" } }],
    ["negative parent", { ...plan, parent: { ...plan.parent, id: -1 } }],
    ["fractional plan", JSON.stringify(plan).replace('"123456"', "123456.000000000001")],
    ["exponent plan", JSON.stringify(plan).replace('"78"', "78e0")],
    ["rounded plan", JSON.stringify(plan).replace('"123456789012345680000"', "123456789012345678901")],
  ]) {
    writeFileSync(planPath, typeof input === "string" ? input : JSON.stringify(input));
    const invalid = spawnSync(process.execPath, [probe, planPath, ...extraArgs], {
      encoding: "utf8", env: {
        ...process.env, PATH: temp + delimiter + process.env.PATH, SCOPE_FIXTURE: "never-call", CALL_MARKER: marker, ...extraEnv,
      },
    });
    assert.equal(existsSync(marker), false, label);
    assert.equal(invalid.status, 2, label);
    assert.equal(invalid.stdout, "");
    assert.match(invalid.stderr, /^Google credential preflight requires a valid reviewed scope file/);
    assert.doesNotMatch(invalid.stderr, /1234567890123456|operator@example/);
  }
  console.log("Verified exact Google scope, reauthentication, disabled identity, CLI override rejection, and redaction.");
} finally {
  rmSync(temp, { recursive: true, force: true });
}
