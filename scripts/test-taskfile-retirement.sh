#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }

for retired in .config/taskfiles .config/hbs.cjs .config/husky .config/run pnpm-lock.yaml local/yarn.lock; do
  [ ! -e "$retired" ] || fail "retired root build artifact exists: $retired"
done

node <<'NODE'
const { scripts } = require("./package.json");
const allowed = new Set([
  "build", "catalog:check", "catalog:generate", "generate:desktop-tools-status",
  "help", "lint", "repair", "sort:software", "start", "test",
  "test:desktop-tools-status", "validate:software",
]);
const expected = {
  "secrets:test-destination-verifier": "node scripts/test-verify-infisical-ledger-destinations.mjs",
  "secrets:test-swarml-mem0": "node scripts/test-swarml-mem0-secret.mjs",
  "secrets:test-swarml-brandfetch": "node scripts/test-swarml-brandfetch-secret.mjs",
  "secrets:verify-destinations": "node scripts/verify-infisical-ledger-destinations.mjs --json",
  "test:mcp-host-manifests": "node scripts/test-mcp-host-manifest-consumer.mjs",
  "test:mcp-client-reconciliation": "node scripts/test-reconcile-mcp-clients.mjs",
  "test:openclaw-mcp-automation": "node scripts/test-openclaw-mcp-automation-adapter.mjs",
  "test:openclaw-systemd-reconciler": "node scripts/test-openclaw-systemd-reconciler.mjs",
  start: "bash start.sh",
  "catalog:check": "node scripts/reconcile-catalog-authority.mjs --check",
  "catalog:generate": "node scripts/reconcile-catalog-authority.mjs --write",
};
for (const [name, command] of Object.entries(scripts)) {
  if (!allowed.has(name) && !Object.hasOwn(expected, name)) throw new Error(`obsolete script: ${name}`);
  if (/task (npm:|commit|fix|preload|publish:|update|vscode)/.test(command)) {
    throw new Error(`legacy task caller: ${name}`);
  }
}
for (const [name, command] of Object.entries(expected)) {
  if (scripts[name] !== command) throw new Error(`unexpected entrypoint: ${name}`);
}
NODE

grep -q 'task provision' start.sh || fail 'start.sh does not dispatch the repository provision task'
if rg -n 'ensureTaskfiles|task (donothing|ci:synchronize|install:software:pipx|new:project|-vvv start)|shared-master/common/\.config/taskfiles' start.sh; then
  fail 'start.sh still contains shared-Taskfile bootstrap callers'
fi

grep -q '^  provision:$' Taskfile.yml || fail 'root Taskfile lacks provision task'
grep -Fq "curl --proto '=https' --tlsv1.2 -fsSL {{.START_URL}} | bash" Taskfile.yml || fail 'provision does not use the HTTPS-only canonical signed bootstrap endpoint'
if awk '/^  provision:$/{found=1; next} found && /^  [a-z]/{exit} found && /bash scripts\/provision\.sh/{direct=1} END{exit !direct}' Taskfile.yml; then
  fail 'provision bypasses signed release verification with the repository provisioner'
fi
grep -q '^  test:scripts:$' Taskfile.yml || fail 'root Taskfile lacks test:scripts task'

printf 'PASS: repository-owned Taskfile is self-contained; dead shared Taskfiles and root locks are retired\n'
