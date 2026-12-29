import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const sourceRoot = new URL("../home/dot_local/bin/", import.meta.url);
const hook = new URL("post-installx/executable_post-nexus-cache.sh", sourceRoot);
const proxy = readFileSync(new URL("executable_megabyte-local-proxy.ts", sourceRoot));
const current = readFileSync(hook, "utf8");
const marker = /^proxy_sha256="[a-f0-9]{64}"$/gm;
if (current.match(marker)?.length !== 1) {
  throw new Error("Expected exactly one managed proxy digest in the Nexus hook");
}
// Chezmoi owns both executables. The hook checks the live process before writing package routes.
const digest = createHash("sha256").update(proxy).digest("hex");
const expected = current.replace(marker, 'proxy_sha256="' + digest + '"');
if (process.argv.includes("--write")) {
  writeFileSync(hook, expected);
} else if (expected !== current) {
  process.stderr.write("Nexus provisioning hook drifted. Run node scripts/sync-nexus-proxy-hook.mjs --write.\n");
  process.exitCode = 1;
}
