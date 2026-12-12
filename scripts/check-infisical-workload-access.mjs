import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { verifyInfisicalCredentialDestination } from "./check-infisical-credential-destination.mjs";

const canaryName = "GOOGLE_CREDENTIAL_SCOPE_CANARY";

export async function verifyInfisicalWorkloadAccess(plan, trustedOrigin, tokens, transport = fetch) {
  const { target, control } = plan ?? {};
  const receipt = {
    scope: "unverified",
    targetRead: "unchecked",
    controlRead: "unchecked",
    targetFromControl: "unchecked",
    controlFromTarget: "unchecked",
  };
  const tokenValues = [tokens?.metadata, tokens?.target, tokens?.control];
  if (!target || !control || tokenValues.some(token => typeof token !== "string" || !token || /\s/.test(token)) ||
      new Set(tokenValues).size !== 3 ||
      ![target.digest, control.digest].every(digest => typeof digest === "string" && /^[a-f0-9]{64}$/.test(digest)) ||
      target.digest === control.digest ||
      (target.projectId === control.projectId && target.environment === control.environment && target.path === control.path)) {
    return receipt;
  }

  for (const scope of [target, control]) {
    const verified = await verifyInfisicalCredentialDestination(scope, trustedOrigin, tokens.metadata, transport);
    if (Object.values(verified).some(state => state !== "verified")) return receipt;
  }
  receipt.scope = "verified";

  async function probe(scope, token, expectRead) {
    const url = new URL(`/api/v4/secrets/${canaryName}`, trustedOrigin);
    url.search = new URLSearchParams({
      projectId: scope.projectId,
      environment: scope.environment,
      secretPath: scope.path,
      type: "shared",
      includeImports: "false",
      expandSecretReferences: "false",
      viewSecretValue: "true",
    });
    try {
      const response = await transport(url, {
        method: "GET",
        headers: { authorization: `Bearer ${token}`, accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      if (!expectRead || response.status !== 200) {
        await response.body?.cancel();
        if (response.status === 403) return "denied";
        return !expectRead && response.ok ? "unexpected_access" : "unverified";
      }
      const { secret } = await response.json();
      if (secret?.secretKey !== canaryName || secret.type !== "shared" || secret.secretPath !== scope.path ||
          secret.workspace !== scope.projectId || secret.environment !== scope.environment ||
          secret.secretValueHidden !== false || typeof secret.secretValue !== "string") return "scope_or_value_unverified";
      const digest = createHash("sha256").update(secret.secretValue).digest("hex");
      return digest === scope.digest ? "verified" : "scope_or_value_unverified";
    } catch {
      return "unverified";
    }
  }

  receipt.targetRead = await probe(target, tokens.target, true);
  receipt.controlRead = await probe(control, tokens.control, true);
  if (receipt.targetRead === "verified" && receipt.controlRead === "verified") {
    receipt.targetFromControl = await probe(target, tokens.control, false);
    receipt.controlFromTarget = await probe(control, tokens.target, false);
  }
  return receipt;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [file] = process.argv.slice(2);
    const plan = JSON.parse(readFileSync(file, "utf8"));
    const receipt = await verifyInfisicalWorkloadAccess(plan, process.env.INFISICAL_TRUSTED_ORIGIN, {
      metadata: process.env.INFISICAL_METADATA_TOKEN,
      target: process.env.INFISICAL_TARGET_WORKLOAD_TOKEN,
      control: process.env.INFISICAL_CONTROL_WORKLOAD_TOKEN,
    });
    console.log(JSON.stringify(receipt));
    if (receipt.scope !== "verified" || receipt.targetRead !== "verified" || receipt.controlRead !== "verified" ||
        receipt.targetFromControl !== "denied" || receipt.controlFromTarget !== "denied") process.exitCode = 1;
  } catch {
    console.error("Infisical workload access requires a valid reviewed scope file.");
    process.exitCode = 2;
  }
}
