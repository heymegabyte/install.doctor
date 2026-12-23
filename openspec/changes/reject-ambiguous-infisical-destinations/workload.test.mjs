import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { verifyInfisicalWorkloadAccess as verify } from "../../../scripts/check-infisical-workload-access.mjs";

const origin = "https://fixture.example.test";
const tokens = { metadata: "fixture", target: "first", control: "second" };
const plan = {};
const replies = [];
const bodies = [];
for (const name of ["target", "control"]) {
  const value = "private-marker-" + name;
  const scope = plan[name] = {
    origin, projectId: "project-" + name, organizationId: "org", path: "/workloads/" + name,
    environment: "prod", environmentId: "env-" + name, folderId: "folder-" + name,
    digest: createHash("sha256").update(value).digest("hex"),
  };
  replies.push({ project: { id: scope.projectId, orgId: "org", deletedEnvironments: [],
    environments: [{ id: scope.environmentId, slug: "prod" }] } });
  replies.push({ folders: [{ name, id: scope.folderId, envId: scope.environmentId }] });
  bodies.push({ secret: { secretKey: "GOOGLE_CREDENTIAL_SCOPE_CANARY", type: "shared",
    secretPath: scope.path, workspace: scope.projectId, environment: scope.environment,
    secretValueHidden: false, secretValue: value } });
}

async function check(index, change) {
  let calls = 0;
  const result = await verify(plan, origin, tokens, async () => {
    const i = calls++;
    if (i < 4) return Response.json(replies[i]);
    if (i === index) return change(structuredClone(bodies[i - 4]));
    return i < 6 ? Response.json(bodies[i - 4]) : new Response(null, { status: 403 });
  });
  assert.doesNotMatch(JSON.stringify(result), /private-marker/);
  return { calls, result };
}

const redirected = response => Object.defineProperty(response, "redirected", { value: true });
for (const [label, change] of Object.entries({
  duplicate: body => new Response(JSON.stringify(body).replace('"secretValue":', '"secretValue":"other","secretValue":')),
  escaped: body => new Response(JSON.stringify(body).replace('"type":', '"\\u0074ype":"other","type":')),
  redirected: body => redirected(Response.json(body)),
  range: body => Response.json(body, { headers: { "content-range": "bytes 0-99/200" } }),
  partial: body => Response.json(body, { status: 206 }),
  oversized: body => new Response(JSON.stringify(body).padEnd(524289)),
  failure: body => Response.json({ ...body, success: false }),
  transport: () => { throw new Error("private-marker"); },
})) {
  test("reject ambiguous own read " + label, async () => {
    for (const i of [4, 5]) {
      const { calls, result } = await check(i, change);
      assert.equal(calls, 6);
      assert.deepEqual(result, {
        scope: "verified", targetRead: i === 4 ? "unverified" : "verified",
        controlRead: i === 5 ? "unverified" : "verified",
        targetFromControl: "unchecked", controlFromTarget: "unchecked",
      });
    }
  });
}

for (const [label, change, expected] of [
  ["denied", () => new Response(null, { status: 403 }), "denied"],
  ["redirected denial", () => redirected(new Response(null, { status: 403 })), "unverified"],
  ["location denial", () => new Response(null, { status: 403, headers: { location: origin } }), "unverified"],
  ["partial denial", () => new Response(null, { status: 403, headers: { "content-range": "bytes 0-99/200" } }), "unverified"],
  ["unauthenticated", () => new Response(null, { status: 401 }), "unverified"],
  ["missing", () => new Response(null, { status: 404 }), "unverified"],
  ["no content", () => new Response(null, { status: 204 }), "unexpected_access"],
  ["partial success", () => new Response("private-marker", { status: 206 }), "unexpected_access"],
  ["unreadable success", () => new Response("private-marker"), "unexpected_access"],
]) {
  test("distinguish reciprocal " + label, async () => {
    for (const i of [6, 7]) {
      const { calls, result } = await check(i, change);
      assert.equal(calls, 8);
      assert.deepEqual(result, {
        scope: "verified", targetRead: "verified", controlRead: "verified",
        targetFromControl: i === 6 ? expected : "denied",
        controlFromTarget: i === 7 ? expected : "denied",
      });
    }
  });
}

test("a direct own denial does not establish isolation", async () => {
  const { result, calls } = await check(4, () => new Response(null, { status: 403 }));
  assert.equal(result.targetRead, "denied");
  assert.equal(result.controlFromTarget, "unchecked");
  assert.equal(calls, 6);
});

for (const field of Object.keys(bodies[0].secret)) {
  test("reject inconsistent " + field, async () => {
    const { result, calls } = await check(4, body => {
      delete body.secret[field];
      return Response.json(body);
    });
    assert.equal(result.targetRead, "scope_or_value_unverified");
    assert.equal(calls, 6);
  });
}

test("reject an unrelated canary value", async () => {
  const { result, calls } = await check(4, body => {
    body.secret.secretValue = "different";
    return Response.json(body);
  });
  assert.equal(result.targetRead, "scope_or_value_unverified");
  assert.equal(calls, 6);
});

test("invalid comparisons stop before destination reads", async () => {
  for (const [input, auth] of [
    [null, tokens], [plan, undefined], [plan, { ...tokens, control: "bad token" }],
    [plan, { ...tokens, metadata: "" }],
    [{ ...plan, control: { ...plan.control, digest: 0 } }, tokens],
    [{ ...plan, control: { ...plan.control, digest: plan.target.digest } }, tokens],
    [{ ...plan, control: { ...plan.target, digest: plan.control.digest } }, tokens],
  ]) {
    let calls = 0;
    const result = await verify(input, origin, auth, () => { calls++; });
    assert.equal(result.scope, "unverified");
    assert.equal(calls, 0);
  }
});

test("workload CLI requires both verified reads and both direct denials", t => {
  const dir = mkdtempSync(join(tmpdir(), "canary-command-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const scope = join(dir, "scope.json");
  const stub = join(dir, "mock.mjs");
  writeFileSync(scope, JSON.stringify(plan));
  const cli = fileURLToPath(new URL("../../../scripts/check-infisical-workload-access.mjs", import.meta.url));
  const env = { HOME: dir, INFISICAL_TRUSTED_ORIGIN: origin, INFISICAL_METADATA_TOKEN: tokens.metadata,
    INFISICAL_TARGET_WORKLOAD_TOKEN: tokens.target, INFISICAL_CONTROL_WORKLOAD_TOKEN: tokens.control };
  for (const fault of [-1, 4, 5, 6, 7]) {
    writeFileSync(stub, [
      "const data = " + JSON.stringify([...replies, ...bodies]) + ";",
      "let n = 0;",
      "globalThis.fetch = async () => {",
      "  const i = n++;",
      "  if (i === " + fault + ") return new Response(null, {status: 401});",
      "  return i < 6 ? Response.json(data[i]) : new Response(null, {status: 403});",
      "};",
    ].join("\n"));
    const child = spawnSync(process.execPath, ["--import", stub, cli, scope], {
      env, timeout: 5000, encoding: "utf8",
    });
    assert.equal(child.status, fault < 0 ? 0 : 1);
    assert.equal(child.stderr, "");
    assert.doesNotMatch(child.stdout, /private-marker/);
    const result = JSON.parse(child.stdout);
    assert.equal(result.scope, "verified");
    if (fault >= 0) {
      const field = ["targetRead", "controlRead", "targetFromControl", "controlFromTarget"][fault - 4];
      assert.equal(result[field], "unverified");
    }
  }
});
