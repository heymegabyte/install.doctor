// US Infisical only. Confirm the operator profile independently in the caller.
// A verified last-sync status is historical. It cannot authorize activation.
const endpoint = "https://app.infisical.com/api/v1/";
const idFields = ["organizationId", "projectId", "environmentId", "folderId", "connectionId", "syncId"];
const names = ["projectName", "connectionName", "syncName", "worker"];
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const label = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/;
const unverified = Object.freeze({ state: "unverified" });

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

function reviewed(p) {
  return Object.keys(p).length === idFields.length + names.length &&
    idFields.every(k => typeof p[k] === "string" && uuid.test(p[k])) &&
    new Set(idFields.map(k => p[k])).size === idFields.length &&
    names.every(k => typeof p[k] === "string" && label.test(p[k]));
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

// Each endpoint returns a single reviewed payload. Unknown top-level fields
// (including continuation hints) require review before accepting evidence.
function validEnvelope(data, field) {
  if (!completeRecord(data)) return false;
  const allowed = [field, "success", "error", "errors"];
  if (field === "secrets") {
    allowed.push("imports", "totalCount");
    if (Object.hasOwn(data, "totalCount") && data.totalCount !== data.secrets?.length) return false;
  }
  return Object.keys(data).every(key => allowed.includes(key));
}

async function read(field, path, token, request, base = endpoint) {
  const response = await request(base + path, {
    method: "GET", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { authorization: "Bearer " + token, accept: "application/json" },
  });
  if (response.status !== 200 || response.redirected !== false || !response.body ||
      response.headers.has("location") || response.headers.has("content-range") || response.headers.has("link")) {
    await response.body?.cancel();
    throw new Error("Unavailable");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 524288) throw new Error("Oversized");
    chunks.push(chunk);
  }
  const data = parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  if (!validEnvelope(data, field)) throw new Error("Invalid reply");
  return data;
}

function matchesProject(p, project) {
  if (!completeRecord(project) || project.id !== p.projectId || project.orgId !== p.organizationId ||
      project.name !== p.projectName || !Array.isArray(project.environments)) return false;
  if (!Array.isArray(project.deletedEnvironments) || !project.deletedEnvironments.every(env =>
      completeRecord(env) && typeof env.id === "string" && uuid.test(env.id) && env.id !== p.environmentId)) return false;
  if (!project.environments.every(env => completeRecord(env) && typeof env.id === "string" && uuid.test(env.id) &&
      typeof env.slug === "string" && env.slug && typeof env.name === "string" && env.name)) return false;
  const candidates = project.environments.filter(env =>
    env.slug.trim().toLowerCase() === "prod" || env.name.trim().toLowerCase() === "production" ||
    env.id === p.environmentId);
  return candidates.length === 1 && production(p, candidates[0]);
}

function production(p, env) {
  return env?.id === p.environmentId && agrees(env, "projectId", p.projectId) &&
    env.slug === "prod" && env.name === "Production";
}

function agrees(record, field, expected) {
  return !Object.hasOwn(record, field) || record[field] === expected;
}

function matchesSync(p, sync) {
  if (!completeRecord(sync)) return false;
  const { destinationConfig: target, syncOptions: options } = sync;
  if (![sync.environment, sync.folder, sync.connection, target, options].every(completeRecord)) return false;
  return sync.id === p.syncId && sync.name === p.syncName && sync.projectId === p.projectId &&
    agrees(sync, "environmentId", p.environmentId) && production(p, sync.environment) && sync.folderId === p.folderId &&
    agrees(sync.folder, "envId", p.environmentId) && agrees(sync.folder, "environmentId", p.environmentId) &&
    agrees(sync.folder, "projectId", p.projectId) && sync.folder.id === p.folderId && sync.folder.path === "/" &&
    sync.connectionId === p.connectionId && sync.connection.id === p.connectionId &&
    sync.connection.app === "cloudflare" && sync.connection.name === p.connectionName &&
    sync.destination === "cloudflare-workers" && target.scriptId === p.worker &&
    target.variableType === "secret_text" && target.previewName == null &&
    sync.isAutoSyncEnabled === true && sync.includeAllSubFolders === false &&
    (!Object.hasOwn(options, "includeAllSubFolders") || options.includeAllSubFolders === false) &&
    options.initialSyncBehavior === "overwrite-destination" && options.keySchema == null &&
    options.disableSecretDeletion === true && options.syncNonSecretBindings === false;
}

export async function verifyWorkerSync(planText, getSession, request = fetch) {
  try {
    if (typeof planText !== "string" || planText.length > 4096) return unverified;
    const p = parse(planText);
    if (!reviewed(p)) return unverified;
    const token = await getSession();
    if (typeof token !== "string" || !token || /\s/.test(token)) return unverified;
    const { project } = await read("project", "projects/" + p.projectId, token, request);
    if (!matchesProject(p, project)) return unverified;
    const { secretSync } = await read("secretSync", "secret-syncs/cloudflare-workers/" + p.syncId, token, request);
    if (!matchesSync(p, secretSync) || secretSync.syncStatus !== "succeeded" ||
        secretSync.lastSyncResult !== "succeeded" || typeof secretSync.lastSyncJobId !== "string" ||
        !secretSync.lastSyncJobId || /\s/.test(secretSync.lastSyncJobId)) return unverified;
    const { lastSyncedAt } = secretSync;
    if (typeof lastSyncedAt !== "string" || lastSyncedAt.length !== 24) return unverified;
    const at = Date.parse(lastSyncedAt);
    if (!(at > 0 && at <= Date.now()) || new Date(at).toISOString() !== lastSyncedAt) return unverified;
    return { state: "verified", lastSyncedAt };
  } catch {
    return unverified;
  }
}

// Only the visible shared entries at the reviewed Production root. No audit
// history, secret contents, proof of delivery or permission to activate login.
export async function verifyWorkerSource(planText, expectedKeys, getSession, request = fetch) {
  try {
    if (!Array.isArray(expectedKeys) || !expectedKeys.length || expectedKeys.length > 128) return unverified;
    const remaining = new Set(expectedKeys);
    if (remaining.size !== expectedKeys.length) return unverified;
    for (const key of remaining) {
      if (typeof key !== "string" || !/^[A-Z_][A-Z0-9_]{0,127}$/.test(key)) return unverified;
    }
    let token;
    const sync = await verifyWorkerSync(planText, async () => {
      token = await getSession();
      return token;
    }, request);
    if (sync.state !== "verified") return unverified;
    const { projectId, environmentId, folderId } = parse(planText);
    const query = new URLSearchParams({
      projectId, environment: "prod", secretPath: "/",
      viewSecretValue: "false", expandSecretReferences: "false", recursive: "false",
      includePersonalOverrides: "false", includeImports: "false",
    });
    const { secrets, imports = [] } = await read("secrets", "secrets?" + query, token, request, "https://app.infisical.com/api/v4/");
    if (!Array.isArray(imports) || imports.length || !Array.isArray(secrets) ||
        secrets.length !== remaining.size) return unverified;
    const seen = new Set();
    let latestEditAt = "";
    const now = Date.now();
    for (const entry of secrets) {
      if (!completeRecord(entry) || typeof entry.id !== "string" || !uuid.test(entry.id) || entry.id !== entry._id ||
          seen.has(entry.id) || entry.workspace !== projectId || entry.environment !== "prod" ||
          !agrees(entry, "projectId", projectId) || !agrees(entry, "environmentId", environmentId) ||
          !agrees(entry, "folderId", folderId) || entry.type !== "shared" || entry.secretPath !== "/" || entry.secretValueHidden !== true ||
          !Number.isSafeInteger(entry.version) || entry.version < 1 || !remaining.delete(entry.secretKey)) {
        return unverified;
      }
      seen.add(entry.id);
      const at = entry.updatedAt;
      if (typeof at !== "string" || at.length !== 24 || !(Date.parse(at) > 0 && Date.parse(at) <= now) ||
          new Date(at).toISOString() !== at) return unverified;
      if (at > latestEditAt) latestEditAt = at;
    }
    return { state: "source_observed", count: seen.size, latestEditAt, lastSyncedAt: sync.lastSyncedAt };
  } catch {
    return unverified;
  }
}
