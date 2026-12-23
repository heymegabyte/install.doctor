import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { verifyInfisicalWorkloadAccess } from "../../../scripts/check-infisical-workload-access.mjs";

const origin = "https://example.invalid";
const tokens = { metadata: "observer", target: "writer", control: "reader" };
const plan = {};
const responses = [];
const canaries = [];
for (const role of ["target", "control"]) {
  const secretValue = "fixture-value-" + role;
  const projectId = "project-" + role;
  const environmentId = "environment-" + role;
  const folderId = "folder-" + role;
  const note = { partial: true, error: "fixture-value-description" };
  plan[role] = {
    origin, organizationId: "org", projectId, environment: "prod", environmentId, path: "/" + role, folderId,
    digest: createHash("sha256").update(secretValue).digest("hex"),
  };
  responses.push({ project: { id: projectId, orgId: "org", deletedEnvironments: [], note,
    environments: [{ id: environmentId, slug: "prod", note }] } });
  responses.push({ folders: [{ id: folderId, envId: environmentId, name: role, note }] });
  canaries[role === "target" ? 0 : 1] = { secret: {
    secretKey: "GOOGLE_CREDENTIAL_SCOPE_CANARY", secretValue, secretValueHidden: false,
    type: "shared", secretPath: "/" + role, workspace: projectId, environment: "prod", note,
  } };
}

responses.push(...canaries);

async function observe(at, transform) {
  let calls = 0;
  const receipt = await verifyInfisicalWorkloadAccess(plan, origin, tokens, async () => {
    const index = calls++;
    const data = structuredClone(responses[index]);
    if (index === at) return transform(data);
    return index < 6 ? Response.json(data) : new Response(null, { status: 403 });
  });
  assert.doesNotMatch(JSON.stringify(receipt), /fixture-value/);
  return { receipt, calls };
}

const link = { link: '<https://example.invalid/more>; rel="next"' };
async function refuse(index, transform) {
  const { receipt, calls } = await observe(index, transform);
  assert.equal(calls, index < 4 ? index + 1 : 6);
  assert.equal(receipt.scope, index < 4 ? "unverified" : "verified");
  assert.equal(receipt.targetRead, index < 4 ? "unchecked" : index === 4 ? "unverified" : "verified");
  assert.equal(receipt.controlRead, index < 4 ? "unchecked" : index === 5 ? "unverified" : "verified");
  assert.equal(receipt.targetFromControl, "unchecked");
  assert.equal(receipt.controlFromTarget, "unchecked");
}

for (const [label, transform] of Object.entries({
  continuation: data => Response.json(data, { headers: link }),
  extraPayload: data => Response.json({ ...data, extra: "fixture-value-other" }),
  failedStatus: data => Response.json({ ...data, statusCode: 503 }),
  morePages: data => Response.json({ ...data, hasMore: true }),
  malformedTotal: data => Response.json({ ...data, totalCount: "1" }),
  missingRows: data => Response.json({ ...data, totalCount: 2 }),
})) {
  test("refuse " + label + " before dependent reads on either side", async () => {
    for (let i = 0; i < 6; i++) await refuse(i, transform);
  });
}

const records = [
  data => data.project,
  data => data.project.environments[0],
  data => data.folders[0],
  data => data.secret,
];
for (const [name, value] of Object.entries({
  success: false, error: "fixture-value-error", errors: ["error"], statusCode: 401, partial: true,
  pagination: {}, hasMore: true, hasNextPage: "false", nextPage: 2, nextCursor: "next",
  nextPageToken: "next", next_page_token: "next",
})) {
  test("reject contradictory " + name + " on each decision record", async () => {
    for (const [index, kind] of [[0, 0], [0, 1], [1, 2], [2, 0], [2, 1], [3, 2], [4, 3], [5, 3]]) {
      await refuse(index, data => {
        records[kind](data)[name] = value;
        return Response.json(data);
      });
    }
  });
}

test("a complete counted page and user annotations are allowed", async () => {
  for (const index of [1, 3]) {
    const { receipt, calls } = await observe(index, data => {
      Object.assign(data.folders[0], { success: true, error: null, errors: [], statusCode: 200,
        partial: false, hasMore: false, hasNextPage: false, nextPageToken: "", nextCursor: null });
      return Response.json({ ...data, totalCount: 1, success: true });
    });
    assert.equal(calls, 8);
    assert.deepEqual(receipt, { scope: "verified", targetRead: "verified", controlRead: "verified",
      targetFromControl: "denied", controlFromTarget: "denied" });
  }
});

test("a link on a denial is ambiguous and a success still signals unexpected access", async () => {
  for (const status of [200, 403]) {
    const { receipt, calls } = await observe(6, () => new Response("fixture-value", { status, headers: link }));
    assert.equal(calls, 8);
    assert.equal(receipt.targetFromControl, status === 403 ? "unverified" : "unexpected_access");
    assert.equal(receipt.controlFromTarget, "denied");
  }
});

test("failed cancellation cannot suppress unexpected reciprocal access", async () => {
  for (const index of [6, 7]) {
    let attempts = 0;
    const { receipt } = await observe(index, () => new Response(new ReadableStream({
      cancel() { attempts++; throw new Error("fixture-value-cancel"); },
    })));
    assert.equal(attempts, 1);
    assert.equal(index === 6 ? receipt.targetFromControl : receipt.controlFromTarget, "unexpected_access");
  }
});

test("a deleted environment ID cannot identify an active destination", async () => {
  for (const index of [0, 2]) {
    const { id } = responses[index].project.environments[0];
    for (const deletedEnvironments of [[{ id: "other", partial: true }], undefined, null, {}, [null], [{}], [{ id: 42 }], [{ id: "" }],
      [{ id, slug: "former" }]]) {
      const { calls, receipt } = await observe(index, data => {
        data.project.deletedEnvironments = deletedEnvironments;
        return Response.json(data);
      });
      assert.equal(calls, index + 1);
      assert.equal(receipt.scope, "unverified");
    }
    const { calls, receipt } = await observe(index, data => {
      data.project.deletedEnvironments = [{ id: "former-id", slug: "prod" }];
      return Response.json(data);
    });
    assert.equal(calls, 8);
    assert.equal(receipt.scope, "verified");
  }
});
