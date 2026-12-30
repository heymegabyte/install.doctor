import { accessSync, constants, statSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

const packageDirectories = ["/Library/Elastic/Agent", "/opt/Elastic/Agent", "/usr/share/elastic-agent"];

// Inspect files directly. An executable discovered on PATH may be untrusted.
export function hasElasticAgent(searchPath, fallbacks = []) {
  return [...searchPath.split(delimiter), ...fallbacks].filter(isAbsolute).some(directory => {
    const file = join(directory, "elastic-agent");
    try {
      if (!statSync(file).isFile()) return false;
      accessSync(file, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

function isFleetOrigin(server) {
  // Reject credentials, paths and query data before URL normalization.
  if (!/^https:\/\/[^\\/@?#\s]+\/?$/i.test(server) || !URL.canParse(server)) return false;
  return new URL(server).port !== "0";
}

export function inspectFleetOptions(server, fingerprint) {
  return {
    fleetServer: !server ? "unset" : isFleetOrigin(server) ? "valid" : "invalid",
    caFingerprint: !fingerprint ? "unset" : /^[a-f0-9]{64}$/i.test(fingerprint) ? "valid" : "invalid",
  };
}

if (import.meta.main) {
  const options = inspectFleetOptions(process.env.ELASTIC_FLEET_SERVER, process.env.ELASTIC_FLEET_CA_FINGERPRINT);
  const executableFound = hasElasticAgent(process.env.PATH ?? "", packageDirectories);
  console.log(JSON.stringify({ executableFound, ...options }));
  if (Object.values(options).includes("invalid")) process.exitCode = 1;
}
