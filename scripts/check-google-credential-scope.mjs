import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const email = /^(?!-)[^\s@]+@[^\s@]+$/;
const projectId = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
// A rounded JSON number can stringify to a different account's decimal ID.
const exactId = value => typeof value === "string" ? /^\d+$/.test(value) :
  Number.isSafeInteger(value) && value >= 0;
const sameId = (observed, reviewed) => exactId(observed) && String(observed) === String(reviewed);

// Identity fields can round to safe integers even for noninteger JSON input.
// Node 24 exposes the original number token. Reject ambiguous representations.
function parseMetadata(text) {
  const parsed = JSON.parse(text, (key, value, context) => {
    if (typeof value !== "number" || !["projectNumber", "id", "uniqueId"].includes(key)) return value;
    return context?.source === String(value) && /^\d+$/.test(context.source) ? value : null;
  });
  // JSON.parse validates syntax but keeps only the last value of duplicate keys.
  // Consume whole strings so punctuation inside values cannot change scope.
  const scopes = [];
  for (const [token, key] of text.matchAll(/("(?:[^"\\]|\\.)*")\s*:?|[{}]/g)) {
    if (token === "{") scopes.push(new Set());
    else if (token === "}") scopes.pop();
    else if (token.endsWith(":")) {
      const name = JSON.parse(key);
      const keys = scopes.at(-1);
      if (keys.has(name)) throw new Error("Ambiguous metadata");
      keys.add(name);
    }
  }
  return parsed;
}

// Every required field is checked below. Reject extra keys at each level.
function checkPlan(plan) {
  return Object.keys(plan).length === 5 && typeof plan.operatorAccount === "string" && email.test(plan.operatorAccount) &&
    typeof plan.projectId === "string" && projectId.test(plan.projectId) && exactId(plan.projectNumber) &&
    Object.keys(plan.parent).length === 2 && ["folder", "organization"].includes(plan.parent.type) && exactId(plan.parent.id) &&
    Object.keys(plan.serviceAccount).length === 2 && typeof plan.serviceAccount.email === "string" &&
    /^[a-z][a-z0-9-]{4,28}[a-z0-9]@[^@]+$/.test(plan.serviceAccount.email) &&
    plan.serviceAccount.email.endsWith(`@${plan.projectId}.iam.gserviceaccount.com`) &&
    exactId(plan.serviceAccount.uniqueId);
}

function readGoogle(plan, args, format) {
  // --account would replace the very property that config list must observe.
  const account = args[0] === "config" ? [] : ["--account", plan.operatorAccount];
  const result = spawnSync("gcloud", [...args, ...account, "--format", format, "--quiet"], {
    encoding: "utf8",
    // Three local checks plus two metadata reads fit the 52-second launcher.
    timeout: args[0] === "config" ? 5_000 : 15_000,
    killSignal: "SIGKILL",
    maxBuffer: 128 * 1024,
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([name]) => name === "CLOUDSDK_CONFIG" || !name.startsWith("CLOUDSDK_"))),
      CLOUDSDK_CORE_DISABLE_PROMPTS: "1",
    },
  });
  if (result.status !== 0) {
    const reauth = /reauthentication|refreshing your current auth/i.test(result.stderr ?? "");
    return { status: reauth ? "reauthentication_required" : "unverified" };
  }
  try {
    return { status: "read", row: parseMetadata(result.stdout) };
  } catch {
    return { status: "unverified" };
  }
}

function operatorIssue(plan) {
  const configuration = readGoogle(plan, ["config", "list"], "json(core.account,auth,api_endpoint_overrides)");
  if (configuration.status !== "read") {
    return { project: configuration.status, serviceAccount: "unchecked" };
  }
  const row = configuration.row;
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    return { project: "unverified", serviceAccount: "unchecked" };
  }
  if (row.core?.account !== plan.operatorAccount) {
    return { project: "operator_account_mismatch", serviceAccount: "unchecked" };
  }
  const overrides = [row.auth, row.api_endpoint_overrides].filter(section => section !== undefined);
  if (overrides.some(section => typeof section !== "object" || section === null ||
      Array.isArray(section) || Object.keys(section).length > 0)) {
    return { project: "identity_override_present", serviceAccount: "unchecked" };
  }
  return null;
}

function preflight(plan) {
  const initial = operatorIssue(plan);
  if (initial) return initial;

  const project = readGoogle(plan, ["projects", "describe", plan.projectId],
    "json(projectId,projectNumber,parent,lifecycleState)");
  const afterProject = operatorIssue(plan);
  if (afterProject) return afterProject;
  if (project.status !== "read") return { project: project.status, serviceAccount: "unchecked" };
  const observedProject = project.row;
  if (observedProject?.projectId !== plan.projectId || !sameId(observedProject.projectNumber, plan.projectNumber) ||
      observedProject.parent?.type !== plan.parent.type || !sameId(observedProject.parent.id, plan.parent.id) ||
      observedProject.lifecycleState !== "ACTIVE") {
    return { project: "scope_mismatch", serviceAccount: "unchecked" };
  }

  const service = readGoogle(plan, ["iam", "service-accounts", "describe", plan.serviceAccount.email, "--project", plan.projectId],
    "json(email,uniqueId,projectId,disabled)");
  const afterService = operatorIssue(plan);
  if (afterService) return afterService;
  if (service.status !== "read") return { project: "verified", serviceAccount: service.status };
  const account = service.row;
  const matches = account?.email === plan.serviceAccount.email &&
    sameId(account.uniqueId, plan.serviceAccount.uniqueId) &&
    account.projectId === plan.projectId && (account.disabled === undefined || account.disabled === false);
  return { project: "verified", serviceAccount: matches ? "verified" : "scope_mismatch" };
}

try {
  if (process.argv.length !== 3 || process.env.CLOUDSDK_ACTIVE_CONFIG_NAME) throw new Error();
  const path = process.argv[2];
  const plan = path && parseMetadata(readFileSync(path, "utf8"));
  if (!checkPlan(plan)) throw new Error();
  const evidence = preflight(plan);
  console.log(JSON.stringify(evidence));
  if (evidence.project !== "verified" || evidence.serviceAccount !== "verified") process.exitCode = 1;
} catch {
  console.error("Google credential preflight requires a valid reviewed scope file.");
  process.exitCode = 2;
}
