import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const id = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/;
const segment = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,95}$/;

// This module must also run standalone. Match the native sync check’s duplicate-key rules.
function parse(text) {
  const value = JSON.parse(text);
  // Never allow JSON's last-value-wins behavior to decide a destination.
  const stack = [];
  for (const [part, field] of text.matchAll(/("(?:[^"\\]|\\.)*")\s*:?|[{}]/g)) {
    if (part === "{") stack.push(new Set());
    else if (part === "}") stack.pop();
    else if (part.endsWith(":")) {
      const key = JSON.parse(field);
      if (stack.at(-1).has(key)) throw new Error("Duplicate field");
      stack.at(-1).add(key);
    }
  }
  return value;
}

function decode(bytes) {
  return parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

export function readInfisicalScope(file) {
  return decode(readFileSync(file));
}

// Check only records used for the decision. Labels, messages and other
// metadata can legitimately contain words like "error" or "partial".
function completeRecord(row) {
  if (!row || typeof row !== "object" || Array.isArray(row) ||
      (Object.hasOwn(row, "success") && row.success !== true) || row.error != null ||
      (row.errors != null && (!Array.isArray(row.errors) || row.errors.length !== 0)) ||
      (Object.hasOwn(row, "statusCode") && row.statusCode !== 200) ||
      Object.hasOwn(row, "pagination")) return false;
  for (const key of ["partial", "hasMore", "hasNextPage"]) {
    if (Object.hasOwn(row, key) && row[key] !== false) return false;
  }
  return ["nextCursor", "nextPage", "nextPageToken", "next_page_token"]
    .every(key => row[key] == null || row[key] === "");
}

// Require the exact endpoint payload. The folder API may supply a count,
// but this check never follows a continuation to establish uniqueness.
function completeReply(data, field) {
  if (!completeRecord(data)) return false;
  const allowed = [field, "success", "error", "errors"];
  if (field === "folders") {
    allowed.push("totalCount");
    if (Object.hasOwn(data, "totalCount") && data.totalCount !== data.folders?.length) return false;
  }
  if (!Object.keys(data).every(key => allowed.includes(key))) return false;
  if (field !== "folders" && !completeRecord(data[field])) return false;
  if (field === "secret") return true;
  const rows = field === "folders" ? data.folders : data.project.environments;
  // uniqueDestination classifies malformed identities as scope mismatches.
  return !Array.isArray(rows) || rows.every(row =>
    !row || typeof row !== "object" || Array.isArray(row) || completeRecord(row));
}

// Never parse the body of a reciprocal denial probe. A 2xx there is
// unexpected access even if the payload is incomplete or unreadable.
export async function readInfisicalReply(response, expectRead, field = "secret") {
  const direct = response.redirected === false && !response.headers.has("location") &&
    !response.headers.has("content-range") && !response.headers.has("link");
  if (!expectRead || !direct || response.status !== 200 || !response.body) {
    if (!expectRead && response.ok) {
      // Even if cancellation fails, a successful status contradicts isolation.
      try { await response.body?.cancel(); } catch {}
      return { state: "unexpected_access" };
    }
    await response.body?.cancel();
    return { state: direct && response.status === 403 ? "denied" : "unverified" };
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 524288) return { state: "unverified" };
    chunks.push(chunk);
  }
  const data = decode(Buffer.concat(chunks));
  if (!completeReply(data, field)) return { state: "unverified" };
  return { state: "read", data };
}

// Match both directions. A second name claiming the reviewed ID is ambiguous
// even if the requested name occurs only once.
function uniqueDestination(rows, field, name, expectedId, environmentId) {
  if (!Array.isArray(rows)) return false;
  let found = false;
  for (const row of rows) {
    if (typeof row?.id !== "string" || !id.test(row.id) ||
        typeof row[field] !== "string" || !row[field] || row[field] !== row[field].trim() ||
        (environmentId !== undefined && row.envId !== environmentId)) return false;
    if (row[field] !== name && row.id !== expectedId) continue;
    if (found || row[field] !== name || row.id !== expectedId) return false;
    found = true;
  }
  return found;
}

export async function verifyInfisicalCredentialDestination(plan, trustedOrigin, token, transport = fetch) {
  let origin;
  try {
    origin = new URL(plan?.origin);
    if (origin.protocol !== "https:" || origin.href !== origin.origin + "/" ||
        typeof plan.origin !== "string" || origin.origin !== trustedOrigin ||
        typeof token !== "string" || !token || /\s/.test(token) ||
        ![plan.projectId, plan.organizationId, plan.environmentId, plan.folderId].every(value =>
          typeof value === "string" && id.test(value)) ||
        typeof plan.environment !== "string" || !segment.test(plan.environment) ||
        typeof plan.path !== "string" || !plan.path.startsWith("/") ||
        !plan.path.slice(1).split("/").every(value => segment.test(value))) {
      throw new Error();
    }
  } catch {
    return { project: "configuration_unverified", environment: "unchecked", folder: "unchecked" };
  }

  async function read(field, path, query = {}) {
    const url = new URL(path, origin);
    url.search = new URLSearchParams(query).toString();
    try {
      const response = await transport(url, {
        method: "GET",
        headers: { authorization: `Bearer ${token}`, accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      return await readInfisicalReply(response, true, field);
    } catch {
      return { state: "unverified" };
    }
  }

  const projectReply = await read("project", `/api/v1/projects/${plan.projectId}`);
  if (projectReply.state !== "read") {
    return { project: projectReply.state, environment: "unchecked", folder: "unchecked" };
  }
  const project = projectReply.data?.project;
  if (project?.id !== plan.projectId || project.orgId !== plan.organizationId) {
    return { project: "scope_mismatch", environment: "unchecked", folder: "unchecked" };
  }
  if (!Array.isArray(project.deletedEnvironments) || !project.deletedEnvironments.every(env =>
      completeRecord(env) && typeof env.id === "string" && id.test(env.id) && env.id !== plan.environmentId)) {
    return { project: "verified", environment: "unverified", folder: "unchecked" };
  }
  if (!uniqueDestination(project.environments, "slug", plan.environment, plan.environmentId)) {
    return { project: "verified", environment: "scope_mismatch", folder: "unchecked" };
  }

  const path = plan.path.slice(1).split("/");
  const name = path.pop();
  const parents = "/" + path.join("/");
  const folderReply = await read("folders", "/api/v2/folders", {
    projectId: plan.projectId, environment: plan.environment, path: parents,
  });
  if (folderReply.state !== "read") {
    return { project: "verified", environment: "verified", folder: folderReply.state };
  }
  const exact = uniqueDestination(folderReply.data?.folders, "name", name, plan.folderId, plan.environmentId);
  return { project: "verified", environment: "verified", folder: exact ? "verified" : "scope_mismatch" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [file] = process.argv.slice(2);
    const plan = readInfisicalScope(file);
    const evidence = await verifyInfisicalCredentialDestination(
      plan, process.env.INFISICAL_TRUSTED_ORIGIN, process.env.INFISICAL_METADATA_TOKEN,
    );
    console.log(JSON.stringify(evidence));
    if (Object.values(evidence).some(value => value !== "verified")) process.exitCode = 1;
  } catch {
    console.error("Infisical destination preflight requires a valid reviewed scope file.");
    process.exitCode = 2;
  }
}
