import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const email = /^[^\s@]+@[^\s@]+$/;
const projectId = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const number = /^\d+$/;

function checkPlan(plan) {
  return typeof plan?.operatorAccount === "string" && email.test(plan.operatorAccount) &&
    projectId.test(plan.projectId ?? "") && number.test(plan.projectNumber ?? "") &&
    ["folder", "organization"].includes(plan.parent?.type) && number.test(plan.parent?.id ?? "") &&
    email.test(plan.serviceAccount?.email ?? "") &&
    plan.serviceAccount.email.endsWith(`@${plan.projectId}.iam.gserviceaccount.com`) &&
    number.test(plan.serviceAccount.uniqueId ?? "");
}

function readGoogle(plan, args, format) {
  const result = spawnSync("gcloud", [...args, "--account", plan.operatorAccount, "--format", format, "--quiet"], {
    encoding: "utf8",
    timeout: 15_000,
    maxBuffer: 128 * 1024,
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("CLOUDSDK_AUTH_"))),
      CLOUDSDK_CORE_DISABLE_PROMPTS: "1",
    },
  });
  if (result.status !== 0) {
    const reauth = /reauthentication|refreshing your current auth/i.test(result.stderr ?? "");
    return { status: reauth ? "reauthentication_required" : "unverified" };
  }
  try {
    return { status: "read", row: JSON.parse(result.stdout) };
  } catch {
    return { status: "unverified" };
  }
}

function preflight(plan) {
  const project = readGoogle(plan, ["projects", "describe", plan.projectId],
    "json(projectId,projectNumber,parent,lifecycleState)");
  if (project.status !== "read") return { project: project.status, serviceAccount: "unchecked" };
  const row = project.row;
  if (row?.projectId !== plan.projectId || String(row.projectNumber) !== String(plan.projectNumber) ||
      row.parent?.type !== plan.parent.type || String(row.parent.id) !== String(plan.parent.id) ||
      row.lifecycleState !== "ACTIVE") {
    return { project: "scope_mismatch", serviceAccount: "unchecked" };
  }

  const service = readGoogle(plan, ["iam", "service-accounts", "describe", plan.serviceAccount.email, "--project", plan.projectId],
    "json(email,uniqueId,projectId,disabled)");
  if (service.status !== "read") return { project: "verified", serviceAccount: service.status };
  const account = service.row;
  const matches = account?.email === plan.serviceAccount.email &&
    String(account.uniqueId) === String(plan.serviceAccount.uniqueId) &&
    account.projectId === plan.projectId && account.disabled !== true;
  return { project: "verified", serviceAccount: matches ? "verified" : "scope_mismatch" };
}

try {
  const [path] = process.argv.slice(2);
  const plan = path && JSON.parse(readFileSync(path, "utf8"));
  if (!checkPlan(plan)) throw new Error("Invalid plan");
  const evidence = preflight(plan);
  console.log(JSON.stringify(evidence));
  if (evidence.project !== "verified" || evidence.serviceAccount !== "verified") process.exitCode = 1;
} catch {
  console.error("Google credential preflight requires a valid reviewed scope file.");
  process.exitCode = 2;
}
