import assert from "node:assert/strict";
import { verifyInfisicalCredentialDestination } from "../../../scripts/check-infisical-credential-destination.mjs";

const origin = "https://vault.example.test";
const plan = {
  origin,
  organizationId: "org-fixture",
  projectId: "project-fixture",
  environment: "prod",
  environmentId: "env-fixture",
  path: "/workloads/post-vision",
  folderId: "folder-fixture",
};
const token = "synthetic-metadata-token";
const project = { id: plan.projectId, orgId: plan.organizationId, deletedEnvironments: [], environments: [{ slug: "prod", id: "env-fixture" }] };
const folder = { id: plan.folderId, name: "post-vision", envId: plan.environmentId };

function mock(projectReply = project, folders = [folder], folderStatus = 200) {
  const paths = [];
  const request = async (url, options) => {
    assert.equal(url.origin, origin);
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.authorization, "Bearer " + token);
    paths.push(url.pathname);
    if (url.pathname === "/api/v1/projects/project-fixture") {
      return Response.json({ project: projectReply });
    }
    assert.equal(url.pathname, "/api/v2/folders");
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      projectId: plan.projectId, environment: "prod", path: "/workloads",
    });
    return Response.json({ folders }, { status: folderStatus });
  };
  return { request, paths };
}

const verified = mock();
assert.deepEqual(await verifyInfisicalCredentialDestination(plan, origin, token, verified.request), {
  project: "verified", environment: "verified", folder: "verified",
});
assert.equal(verified.paths.length, 2);
const wrongOrganization = mock({ ...project, orgId: "other-org" });
assert.equal((await verifyInfisicalCredentialDestination(plan, origin, token, wrongOrganization.request)).project,
  "scope_mismatch");
assert.equal(wrongOrganization.paths.length, 1);
const wrongEnvironment = mock({ ...project, environments: [{ slug: "prod", id: "other-env" }] });
assert.equal((await verifyInfisicalCredentialDestination(plan, origin, token, wrongEnvironment.request)).environment,
  "scope_mismatch");
assert.equal(wrongEnvironment.paths.length, 1);
for (const [rows, expected] of [
  [[{ ...folder, id: "other-folder" }], "scope_mismatch"],
  [[folder, folder], "scope_mismatch"],
  [[{ ...folder, envId: "other-env" }], "scope_mismatch"],
  [[folder], "denied"],
]) {
  const fixture = mock(project, rows, expected === "denied" ? 403 : 200);
  assert.equal((await verifyInfisicalCredentialDestination(plan, origin, token, fixture.request)).folder, expected);
}
for (const invalid of [
  { ...plan, origin: "https://other.example.test" },
  { ...plan, path: "/workloads/../other" },
]) {
  const fixture = mock();
  assert.equal((await verifyInfisicalCredentialDestination(invalid, origin, token, fixture.request)).project,
    "configuration_unverified");
  assert.equal(fixture.paths.length, 0);
}
const redirect = async () => { throw new Error("synthetic transport refused a redirect"); };
assert.equal((await verifyInfisicalCredentialDestination(plan, origin, token, redirect)).project, "unverified");
console.log("Verified exact Infisical metadata scope, mismatches, denial, and transport limits.");
