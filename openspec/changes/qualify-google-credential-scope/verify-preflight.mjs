import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const temp = mkdtempSync(join(tmpdir(), "google-scope-"));
const probe = fileURLToPath(new URL("../../../scripts/check-google-credential-scope.mjs", import.meta.url));
const planPath = join(temp, "scope.json");
const stub = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[args.indexOf("--account") + 1] !== "operator@example.test") process.exit(7);
if (process.env.CLOUDSDK_AUTH_ACCESS_TOKEN || process.env.CLOUDSDK_API_ENDPOINT_OVERRIDES_IAM) process.exit(8);
const mode = process.env.SCOPE_FIXTURE;
if (mode === "reauth") {
  console.error("reauthentication required SYNTHETIC_PRIVATE_SENTINEL");
  process.exit(1);
}
if (args[0] === "config") {
  const rows = {
    "configured-impersonation": {auth: {impersonate_service_account: "SYNTHETIC_PRIVATE_SENTINEL"}},
    "configured-endpoint": {api_endpoint_overrides: {iam: "SYNTHETIC_PRIVATE_SENTINEL"}},
  };
  console.log(JSON.stringify({core: {account: mode === "wrong-operator" ? "other@example.test" : "operator@example.test"}, ...rows[mode]}));
  process.exit(0);
}
if (args[0] === "projects") {
  console.log(JSON.stringify({
    projectId: "fixture-project", projectNumber: "123456", lifecycleState: "ACTIVE",
    parent: { type: "folder", id: mode === "wrong-parent" ? "89" : "78" },
  }));
} else {
  console.log(JSON.stringify({
    email: "bootstrap@fixture-project.iam.gserviceaccount.com", projectId: "fixture-project",
    uniqueId: mode === "wrong-account" ? "654" : "321", disabled: mode === "disabled",
  }));
}
`;
try {
  writeFileSync(join(temp, "gcloud"), stub, { mode: 0o700 });
  writeFileSync(planPath, JSON.stringify({
    operatorAccount: "operator@example.test", projectId: "fixture-project", projectNumber: "123456",
    parent: { type: "folder", id: "78" },
    serviceAccount: { email: "bootstrap@fixture-project.iam.gserviceaccount.com", uniqueId: "321" },
  }), { mode: 0o600 });
  for (const [mode, project, serviceAccount] of [
    ["ok", "verified", "verified"],
    ["reauth", "reauthentication_required", "unchecked"],
    ["wrong-operator", "operator_account_mismatch", "unchecked"],
    ["configured-impersonation", "identity_override_present", "unchecked"],
    ["configured-endpoint", "identity_override_present", "unchecked"],
    ["wrong-parent", "scope_mismatch", "unchecked"],
    ["wrong-account", "verified", "scope_mismatch"],
    ["disabled", "verified", "scope_mismatch"],
  ]) {
    const result = spawnSync(process.execPath, [probe, planPath], {
      encoding: "utf8",
      env: {
        ...process.env, PATH: temp + delimiter + process.env.PATH, SCOPE_FIXTURE: mode,
        CLOUDSDK_AUTH_ACCESS_TOKEN: "SYNTHETIC_PRIVATE_SENTINEL",
        CLOUDSDK_API_ENDPOINT_OVERRIDES_IAM: "SYNTHETIC_PRIVATE_SENTINEL",
      },
    });
    assert.equal(result.status, mode === "ok" ? 0 : 1, mode);
    assert.deepEqual(JSON.parse(result.stdout), { project, serviceAccount }, mode);
    assert.doesNotMatch(result.stdout + result.stderr, /SYNTHETIC_PRIVATE_SENTINEL/);
  }
  console.log("Verified exact Google scope, reauthentication, disabled identity, CLI override rejection, and redaction.");
} finally {
  rmSync(temp, { recursive: true, force: true });
}
