import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const email = /^(?!-)[^\s@]+@[^\s@]+$/;
const projectId = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
// A rounded JSON number can stringify to a different account's decimal ID.
const exactId = value => typeof value === "string" ? /^\d+$/.test(value) :
  Number.isSafeInteger(value) && value >= 0;
const sameId = (observed, reviewed) => exactId(observed) && String(observed) === String(reviewed);

// Inspect projected records, not arbitrary dictionaries such as labels.
// A zero exit cannot resolve conflicting failure or continuation evidence.
function incompleteRecord(row) {
  if (!row || typeof row !== "object" || Array.isArray(row)) return false;
  return (Object.hasOwn(row, "success") && row.success !== true) || row.error != null ||
    [row.errors, row.unreachable].some(items => items != null && (!Array.isArray(items) || items.length !== 0)) ||
    (Object.hasOwn(row, "hasMore") && row.hasMore !== false) ||
    [row.nextPageToken, row.next_page_token].some(token => token != null && token !== "");
}

function parseReply(text) {
  const value = parseMetadata(text);
  for (const row of Array.isArray(value) ? value : [value]) {
    if ([row, row?.core, row?.parent, row?.oidc].some(incompleteRecord)) {
      throw new Error("Incomplete metadata");
    }
  }
  return value;
}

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

// SDK 569.0.0 converts a required challenge to ReauthFailError when
// prompting is disabled. Match the whole diagnostic, never a quoted example.
const quietFailure = "Reauthentication failed. cannot prompt during non-interactive execution.";
const refreshPrefix = "There was a problem refreshing your current auth tokens: ";
const loginAdvice = "\nPlease run:\n\n  $ gcloud auth login\n\nto obtain new credentials.";
const accountAdvice = "\n\nIf you have already logged in with a different account, run:\n\n" +
  "  $ gcloud config set account ACCOUNT\n\nto select an already authenticated account to use.";

function quietChallenge(stderr) {
  const text = stderr.replaceAll("\r\n", "\n").trim()
    .replace(/^ERROR: \(gcloud\.[a-z0-9.-]+\) /, "");
  const message = text.startsWith(refreshPrefix) ? text.slice(refreshPrefix.length) : text;
  return message === quietFailure || message === quietFailure + loginAdvice ||
    message === quietFailure + loginAdvice + accountAdvice;
}

// A generic token-refresh wrapper can contain network errors as well as
// challenges. Only report an actionable cause when the evidence agrees.
function failureStatus({ status, error, signal, stderr }) {
  if (!Number.isInteger(status) || status < 1 || error || signal ||
      typeof stderr !== "string" || stderr.includes("\uFFFD")) return "unverified";
  if (stderr.includes(quietFailure)) {
    return quietChallenge(stderr) ? "reauthentication_required" : "unverified";
  }
  const challenge = /\breauth(?:entication)? (?:is )?(?:required|needed)\b/i.test(stderr) ||
    (/\binvalid_grant\b/i.test(stderr) && /\b(?:invalid_rapt|rapt_required)\b/i.test(stderr));
  const transient = /\b(?:server_error|temporarily[ _]unavailable|50[0234] server error)\b/i.test(stderr) ||
    /\bHTTP(?:\/[\d.]+)? (?:error )?(?:429|50[0234])\b/i.test(stderr) ||
    /\b(?:ETIMEDOUT|timeout|timed out|temporary failure in name resolution|connection (?:reset by peer|refused))\b/i.test(stderr);
  // Match the HTTP status line and client-exception forms without
  // interpreting arbitrary numeric identifiers as denial evidence.
  const denied = /\bHTTP(?:\/[\d.]+)?\s+(?:error\s+)?40[13]\b/i.test(stderr) ||
    /\b40[13]\s+client error\b/i.test(stderr) ||
    /\b(?:unauthorized|forbidden|permission[ _]denied|access[ _]denied)\b/i.test(stderr);
  if (challenge === transient || denied ||
      /\breauth(?:entication)? (?:is )?not (?:required|needed)\b/i.test(stderr)) {
    return "unverified";
  }
  return challenge ? "reauthentication_required" : "transient_failure";
}

const reportTimeout = process.argv.length === 4 && process.argv[3] === "--report-timeout";

function readGoogle(plan, args, format) {
  // --account would replace the very property that config list must observe.
  const account = args[0] === "config" ? [] : ["--account", plan.operatorAccount];
  const result = spawnSync("gcloud", [...args, ...account, "--format", format, "--quiet"], {
    encoding: "utf8",
    // Basic mode uses five calls. The optional binding check uses eleven.
    timeout: args[0] === "config" ? 5_000 : 15_000,
    killSignal: "SIGKILL",
    maxBuffer: 128 * 1024,
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([name]) => name === "CLOUDSDK_CONFIG" || !name.startsWith("CLOUDSDK_"))),
      CLOUDSDK_CORE_DISABLE_PROMPTS: "1",
    },
  });
  // Only the child-process result can identify a local timeout. Never use
  // provider text, elapsed time, or a signal alone as that evidence.
  if (reportTimeout && result.status === null && result.signal === "SIGKILL" &&
      result.error?.code === "ETIMEDOUT") {
    return { status: "unverified", timeoutAt: args[0] };
  }
  if (result.status !== 0) return { status: failureStatus(result) };
  try {
    return { status: "read", row: parseReply(result.stdout) };
  } catch {
    return { status: "unverified" };
  }
}

function operatorIssue(plan) {
  const configuration = readGoogle(plan, ["config", "list"], "json(core.account,auth,api_endpoint_overrides)");
  if (configuration.status !== "read") {
    return { project: configuration.status, serviceAccount: "unchecked", timeoutAt: configuration.timeoutAt };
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
  if (project.status !== "read") return { project: project.status, serviceAccount: "unchecked", timeoutAt: project.timeoutAt };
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
  if (service.status !== "read") return { project: "verified", serviceAccount: service.status, timeoutAt: service.timeoutAt };
  const account = service.row;
  const matches = account?.email === plan.serviceAccount.email &&
    sameId(account.uniqueId, plan.serviceAccount.uniqueId) &&
    account.projectId === plan.projectId && (account.disabled === undefined || account.disabled === false);
  return { project: "verified", serviceAccount: matches ? "verified" : "scope_mismatch" };
}

// Accept one deliberately narrow, project-local OIDC profile. A reviewed
// subject must be immutable at its issuer. Metadata cannot prove that property.
function reviewBinding(plan, trust) {
  const fields = ["projectId", "projectNumber", "serviceAccountId", "poolId", "providerId", "issuer", "audience", "subject"];
  const id = /^(?!gcp-)[a-z][a-z0-9-]{2,30}[a-z0-9]$/;
  if (!trust || Object.keys(trust).length !== fields.length ||
      !fields.every(key => Object.hasOwn(trust, key) && typeof trust[key] === "string") ||
      trust.projectId !== plan.projectId || !sameId(trust.projectNumber, plan.projectNumber) ||
      !sameId(trust.serviceAccountId, plan.serviceAccount.uniqueId) ||
      !id.test(trust.poolId) || !id.test(trust.providerId) ||
      [".", ".."].includes(trust.subject) || !/^[a-zA-Z0-9_:.@-]{1,127}$/.test(trust.subject) ||
      !/^https:\/\/[a-z0-9.-]+(?:\/[a-zA-Z0-9_.~-]+)*$/.test(trust.issuer)) throw new Error();
  const issuer = new URL(trust.issuer);
  if (!issuer.hostname.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
      issuer.origin + (issuer.pathname === "/" ? "" : issuer.pathname) !== trust.issuer) throw new Error();
  const pool = "projects/" + trust.projectNumber + "/locations/global/workloadIdentityPools/" + trust.poolId;
  const provider = pool + "/providers/" + trust.providerId;
  if (trust.audience !== "https://iam.googleapis.com/" + provider) throw new Error();
  return { ...trust, pool, provider, principal: "principal://iam.googleapis.com/" + pool + "/subject/" + trust.subject };
}

function one(values, value) {
  return Array.isArray(values) && values.length === 1 && values[0] === value;
}

function active(row, name) {
  return row?.name === name && row.state === "ACTIVE" && (row.disabled === undefined || row.disabled === false);
}

function providerMatches(rows, trust) {
  if (!Array.isArray(rows) || rows.length !== 1 || !active(rows[0], trust.provider)) return false;
  const row = rows[0];
  return row.oidc?.issuerUri === trust.issuer && one(row.oidc.allowedAudiences, trust.audience) &&
    row.attributeMapping?.["google.subject"] === "assertion.sub" && Object.keys(row.attributeMapping).length === 1 &&
    row.attributeCondition === "assertion.sub == '" + trust.subject + "'";
}

function directBindingMatches(policy, trust) {
  const bindings = policy?.bindings;
  if (!Array.isArray(bindings) || bindings.length !== 1) return false;
  const binding = bindings[0];
  return binding?.role === "roles/iam.workloadIdentityUser" && Object.keys(binding).length === 2 &&
    one(binding.members, trust.principal);
}

function checkBinding(plan, trust, evidence) {
  const held = { ...evidence, federation: "unchecked", workloadAccess: "unchecked" };
  if (evidence.serviceAccount !== "verified") return held;
  const steps = [
    [["iam", "workload-identity-pools", "describe", trust.poolId, "--location=global"],
      "json(name,state,disabled)", row => active(row, trust.pool)],
    [["iam", "workload-identity-pools", "providers", "list", "--workload-identity-pool=" + trust.poolId,
      "--location=global", "--limit=2"],
      "json(name,state,disabled,attributeMapping,attributeCondition,oidc.issuerUri,oidc.allowedAudiences)", providerMatches],
    [["iam", "service-accounts", "get-iam-policy", trust.serviceAccountId], "json(bindings)", directBindingMatches],
  ];
  for (const [command, format, matches] of steps) {
    const result = readGoogle(plan, [...command, "--project", plan.projectId], format);
    const drift = operatorIssue(plan);
    if (drift) return { ...held, ...drift };
    if (result.status !== "read") return { ...held, federation: result.status };
    if (!matches(result.row, trust)) return { ...held, federation: "metadata_mismatch" };
  }
  return { ...held, federation: "direct_binding_matched" };
}

try {
  const mode = process.argv.length === 5 && process.argv[3] === "--federation";
  if ((!mode && !reportTimeout && process.argv.length !== 3) || process.env.CLOUDSDK_ACTIVE_CONFIG_NAME) throw new Error();
  const path = process.argv[2];
  const plan = path && parseMetadata(readFileSync(path, "utf8"));
  if (!checkPlan(plan)) throw new Error();
  const trust = mode && reviewBinding(plan, parseMetadata(readFileSync(process.argv[4], "utf8")));
  const scope = preflight(plan);
  const evidence = mode ? checkBinding(plan, trust, scope) : scope;
  console.log(JSON.stringify(evidence));
  if (evidence.project !== "verified" || evidence.serviceAccount !== "verified" ||
      (mode && evidence.federation !== "direct_binding_matched")) process.exitCode = 1;
} catch {
  console.error("Google credential preflight requires a valid reviewed scope file.");
  process.exitCode = 2;
}
