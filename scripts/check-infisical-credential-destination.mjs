import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const id = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/;
const segment = /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,95}$/;

export async function verifyInfisicalCredentialDestination(plan, trustedOrigin, token, transport = fetch) {
  let origin;
  try {
    origin = new URL(plan?.origin);
    if (origin.protocol !== "https:" || origin.href !== origin.origin + "/" ||
        origin.origin !== trustedOrigin || !token ||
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

  async function read(path, query = {}) {
    const url = new URL(path, origin);
    url.search = new URLSearchParams(query).toString();
    try {
      const response = await transport(url, {
        method: "GET",
        headers: { authorization: `Bearer ${token}`, accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return { state: response.status === 403 ? "denied" : "unverified" };
      return { state: "read", data: await response.json() };
    } catch {
      return { state: "unverified" };
    }
  }

  const projectReply = await read(`/api/v1/projects/${plan.projectId}`);
  if (projectReply.state !== "read") {
    return { project: projectReply.state, environment: "unchecked", folder: "unchecked" };
  }
  const project = projectReply.data?.project;
  if (project?.id !== plan.projectId || project.orgId !== plan.organizationId) {
    return { project: "scope_mismatch", environment: "unchecked", folder: "unchecked" };
  }
  const environments = Array.isArray(project.environments) ?
    project.environments.filter(row => row?.slug === plan.environment) : [];
  if (environments.length !== 1 || environments[0].id !== plan.environmentId) {
    return { project: "verified", environment: "scope_mismatch", folder: "unchecked" };
  }

  const path = plan.path.slice(1).split("/");
  const name = path.pop();
  const parents = "/" + path.join("/");
  const folderReply = await read("/api/v2/folders", {
    projectId: plan.projectId, environment: plan.environment, path: parents,
  });
  if (folderReply.state !== "read") {
    return { project: "verified", environment: "verified", folder: folderReply.state };
  }
  const rows = folderReply.data?.folders;
  const matches = Array.isArray(rows) ? rows.filter(row => row?.name === name) : [];
  const exact = matches.length === 1 && matches[0].id === plan.folderId &&
    matches[0].envId === plan.environmentId;
  return { project: "verified", environment: "verified", folder: exact ? "verified" : "scope_mismatch" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [file] = process.argv.slice(2);
    const plan = JSON.parse(readFileSync(file, "utf8"));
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
