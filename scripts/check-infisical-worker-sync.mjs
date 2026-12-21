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

async function read(path, token, request) {
  const response = await request(endpoint + path, {
    method: "GET", redirect: "error", signal: AbortSignal.timeout(10000),
    headers: { authorization: "Bearer " + token, accept: "application/json" },
  });
  if (response.status !== 200 || response.redirected || !response.body) throw new Error("Unavailable");
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 524288) throw new Error("Oversized");
    chunks.push(chunk);
  }
  return parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
}

function matchesProject(p, project) {
  if (project?.id !== p.projectId || project.orgId !== p.organizationId ||
      project.name !== p.projectName || !Array.isArray(project.environments)) return false;
  if (!project.environments.every(env => typeof env?.id === "string" && uuid.test(env.id) &&
      typeof env.slug === "string" && env.slug && typeof env.name === "string" && env.name)) return false;
  const candidates = project.environments.filter(env => env.slug === "prod" || env.id === p.environmentId);
  return candidates.length === 1 && production(p, candidates[0]);
}

function production(p, env) {
  return env?.id === p.environmentId && env.slug === "prod" && env.name === "Production";
}

function matchesSync(p, sync) {
  const { destinationConfig: target, syncOptions: options } = sync;
  return sync.id === p.syncId && sync.name === p.syncName && sync.projectId === p.projectId &&
    production(p, sync.environment) && sync.folderId === p.folderId &&
    sync.folder.id === p.folderId && sync.folder.path === "/" &&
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
    const { project } = await read("projects/" + p.projectId, token, request);
    if (!matchesProject(p, project)) return unverified;
    const { secretSync } = await read("secret-syncs/cloudflare-workers/" + p.syncId, token, request);
    if (!matchesSync(p, secretSync) || secretSync.syncStatus !== "succeeded" ||
        secretSync.lastSyncResult !== "succeeded" || typeof secretSync.lastSyncJobId !== "string" ||
        !secretSync.lastSyncJobId || /\s/.test(secretSync.lastSyncJobId)) return unverified;
    const { lastSyncedAt } = secretSync;
    if (typeof lastSyncedAt !== "string" || lastSyncedAt.length !== 24) return unverified;
    const at = Date.parse(lastSyncedAt);
    if (!(at <= Date.now()) || new Date(at).toISOString() !== lastSyncedAt) return unverified;
    return { state: "verified", lastSyncedAt };
  } catch {
    return unverified;
  }
}
