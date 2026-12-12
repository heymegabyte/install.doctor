import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const keys = ["BETTER_AUTH_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"];
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const api = "https://api.cloudflare.com/client/v4";

function validPlan(plan) {
  try {
    const origin = new URL(plan.origin);
    return origin.protocol === "https:" && plan.origin === origin.origin &&
      /^[0-9a-f]{32}$/.test(plan.accountId) && /^[a-z0-9][a-z0-9-]{0,62}$/.test(plan.worker) &&
      [plan.activeVersion, plan.authDatabaseId].every(value => typeof value === "string" && uuid.test(value)) &&
      (plan.approvalId === undefined || typeof plan.approvalId === "string" && uuid.test(plan.approvalId)) &&
      ["google", "github"].every(provider =>
        plan.callbacks?.[provider] === origin.origin + "/api/auth/callback/" + provider);
  } catch {
    return false;
  }
}

export async function stageWorkerOAuthSecrets(plan, { token, secrets, apply = false, transport = fetch } = {}) {
  if (!validPlan(plan) || typeof token !== "string" || !token || /\s/.test(token)) return { state: "configuration_unverified" };
  if (apply && !plan.approvalId) return { state: "approval_reference_required" };
  if (apply && (Object.keys(secrets ?? {}).length !== keys.length ||
      keys.some(key => typeof secrets[key] !== "string" || !secrets[key].trim()) ||
      secrets.BETTER_AUTH_SECRET.length < 32)) return { state: "credential_input_invalid" };

  const prefix = `/accounts/${plan.accountId}/workers`;
  const versions = `${prefix}/workers/${plan.worker}/versions`;
  const latestPath = `${versions}/latest`;
  const deploymentsPath = `${prefix}/scripts/${plan.worker}/deployments`;
  const tag = plan.approvalId ? `oauth-stage-${plan.approvalId}` : null;

  let phase;
  let httpStatus;
  async function request(path, method = "GET", body) {
    phase = path === deploymentsPath ? "active_deployment" :
      path === latestPath ? (method === "PATCH" ? "stage_version" : "latest_version") : "active_version";
    httpStatus = undefined;
    const response = await transport(api + path, {
      method,
      redirect: "error",
      headers: { authorization: `Bearer ${token}`, accept: "application/json",
        ...(body ? { "content-type": "application/merge-patch+json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      httpStatus = response.status;
      await response.body?.cancel();
      throw new Error("Cloudflare operation failed");
    }
    const reply = await response.json();
    if (reply.success !== true || !reply.result) throw new Error("Cloudflare result unverified");
    return reply.result;
  }

  async function activeMatches() {
    const result = await request(deploymentsPath);
    const deployments = result.deployments;
    if (!Array.isArray(deployments) || deployments.some(row => !Number.isFinite(Date.parse(row.created_on)))) return false;
    const active = deployments.sort((a, b) => Date.parse(b.created_on) - Date.parse(a.created_on))[0]?.versions;
    return active?.length === 1 && active[0].version_id === plan.activeVersion && active[0].percentage === 100;
  }

  function scoped(version) {
    const database = version?.env?.AUTH_DB;
    const flag = version?.env?.ACCOUNT_AUTH_ENABLED;
    return database?.type === "d1" && (database.database_id ?? database.id) === plan.authDatabaseId &&
      (!database.id || database.id === plan.authDatabaseId) &&
      (!flag || flag.type === "plain_text" && flag.text === "false") &&
      Number.isSafeInteger(version.number) && version.number > 0;
  }

  async function staged(base, version) {
    if (!tag || !scoped(version) || !uuid.test(version.id) || version.id === base.id || version.number !== base.number + 1 ||
        version.annotations?.["workers/tag"] !== tag ||
        keys.some(key => version.env[key]?.type !== "secret_text") || !await activeMatches()) return null;
    return { state: "staged", version: version.id, deployment: "unchanged" };
  }

  let attempted = false;
  try {
    if (!await activeMatches()) return { state: "active_version_mismatch" };
    const base = await request(`${versions}/${plan.activeVersion}`);
    if (base.id !== plan.activeVersion || !scoped(base)) return { state: "binding_scope_mismatch" };
    const latest = await request(latestPath);
    if (latest.id !== base.id) return await staged(base, latest) ?? { state: "latest_version_mismatch" };
    if (!apply) return { state: "preflight_passed", activeVersion: base.id };

    attempted = true;
    const result = await request(latestPath, "PATCH", {
      env: Object.fromEntries(keys.map(key => [key, { type: "secret_text", text: secrets[key] }])),
      annotations: { "workers/tag": tag, "workers/message": "Stage approved OAuth bindings" },
    });
    const readback = await request(latestPath);
    if (readback.id !== result.id) return { state: "reconcile_before_retry" };
    return await staged(base, readback) ?? { state: "reconcile_before_retry" };
  } catch {
    return { state: attempted ? "reconcile_before_retry" : "provider_unverified", phase, httpStatus };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [file, option, ...remaining] = process.argv.slice(2);
    if (!file || (option && option !== "--stage") || remaining.length) throw new Error("Invalid arguments");
    const plan = JSON.parse(readFileSync(file, "utf8"));
    const apply = option === "--stage";
    if (apply && process.stdin.isTTY) throw new Error("Use broker-provided standard input");
    const secrets = apply ? JSON.parse(readFileSync(0, "utf8")) : undefined;
    const receipt = await stageWorkerOAuthSecrets(plan, { token: process.env.CLOUDFLARE_API_TOKEN, secrets, apply });
    console.log(JSON.stringify(receipt));
    if (!["staged", "preflight_passed"].includes(receipt.state)) process.exitCode = 1;
  } catch {
    console.error("OAuth staging requires a reviewed plan and, when staging, broker-provided JSON on standard input.");
    process.exitCode = 2;
  }
}
