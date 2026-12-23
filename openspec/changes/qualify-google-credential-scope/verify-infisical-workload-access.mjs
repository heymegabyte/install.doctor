import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { verifyInfisicalWorkloadAccess } from "../../../scripts/check-infisical-workload-access.mjs";

const origin = "https://vault.example.test";
const canaryName = "GOOGLE_CREDENTIAL_SCOPE_CANARY";
const tokens = { metadata: "metadata-token", target: "target-token", control: "control-token" };
const values = { target: "synthetic target", control: "synthetic control" };
const plan = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, {
  origin,
  organizationId: "org-fixture",
  projectId: "project-" + name,
  environment: "prod",
  environmentId: "env-" + name,
  path: "/workloads/" + name,
  folderId: "folder-" + name,
  digest: createHash("sha256").update(value).digest("hex"),
}]));

function fixture({ acrossStatus = 403, controlPositiveStatus = 200 } = {}) {
  const calls = [];
  async function request(url, options) {
    assert.equal(url.origin, origin);
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    const kind = url.pathname.startsWith("/api/v1/projects/") ? "project" :
      url.pathname === "/api/v2/folders" ? "folder" : "canary";
    const projectId = kind === "project" ? url.pathname.split("/").at(-1) : url.searchParams.get("projectId");
    const name = Object.keys(plan).find(key => plan[key].projectId === projectId);
    const scope = plan[name];
    const token = options.headers.authorization.slice("Bearer ".length);
    calls.push([kind, name, token]);
    if (kind === "project") return Response.json({
      project: { id: projectId, orgId: scope.organizationId, deletedEnvironments: [], environments: [{ slug: "prod", id: scope.environmentId }] },
    });
    if (kind === "folder") return Response.json({
      folders: [{ id: scope.folderId, name, envId: scope.environmentId }],
    });
    assert.equal(url.pathname, "/api/v4/secrets/" + canaryName);
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      projectId, environment: "prod", secretPath: scope.path, type: "shared",
      includeImports: "false", expandSecretReferences: "false", viewSecretValue: "true",
    });
    if (token !== tokens[name]) return Response.json({ secret: { secretValue: "never parse this" } }, { status: acrossStatus });
    if (name === "control" && controlPositiveStatus !== 200) return Response.json({}, { status: controlPositiveStatus });
    return Response.json({
      secret: { secretKey: canaryName, type: "shared", secretPath: scope.path, workspace: projectId,
        environment: "prod", secretValue: values[name], secretValueHidden: false },
    });
  }
  return { request, calls };
}

const good = fixture();
assert.deepEqual(await verifyInfisicalWorkloadAccess(plan, origin, tokens, good.request), {
  scope: "verified", targetRead: "verified", controlRead: "verified",
  targetFromControl: "denied", controlFromTarget: "denied",
});
assert.deepEqual(good.calls.slice(-4), [
  ["canary", "target", tokens.target], ["canary", "control", tokens.control],
  ["canary", "target", tokens.control], ["canary", "control", tokens.target],
]);

const expired = fixture({ controlPositiveStatus: 401 });
const noControl = await verifyInfisicalWorkloadAccess(plan, origin, tokens, expired.request);
assert.equal(noControl.controlRead, "unverified");
assert.equal(noControl.targetFromControl, "unchecked");
assert.equal(expired.calls.length, 6);
for (const [code, expected] of [[200, "unexpected_access"], [404, "unverified"], [429, "unverified"]]) {
  assert.equal((await verifyInfisicalWorkloadAccess(plan, origin, tokens, fixture({ acrossStatus: code }).request)).targetFromControl, expected);
}
const invalid = fixture();
assert.equal((await verifyInfisicalWorkloadAccess(plan, origin, { ...tokens, control: tokens.target }, invalid.request)).scope, "unverified");
assert.equal(invalid.calls.length, 0);
console.log("Verified scoped reads, reciprocal denial, unexpected access and negative-control failures without outputting values.");
