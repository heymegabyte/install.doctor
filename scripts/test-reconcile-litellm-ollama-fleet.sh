#!/usr/bin/env bash
# Regression gate for the Ollama GPU fleet reconciler (scripts/reconcile-litellm-ollama-fleet.sh),
# part of the rotate-eligible-gpu-ollama-fleet change. Guards its contract:
#   - only aliases with an existing ollama_chat/qwen2.5:7b-instruct template gain a deployment,
#   - each added entry carries the authenticated api_base + rpm + OLLAMA_GATEWAY_TOKEN,
#   - enrollment is idempotent (an already-enrolled origin returns 0 and writes nothing),
#   - a catalog with no eligible template adds nothing.
# Hermetic (mktemp fixtures, no network, no host mutation). This is the discoverable .sh form of the
# retired scripts/test-reconcile-litellm-ollama-fleet.py, so scripts/test-all.sh now actually runs it.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RECONCILE="$ROOT/scripts/reconcile-litellm-ollama-fleet.sh"

say() { command -v gum >/dev/null 2>&1 && gum style --foreground 51 -- "$*" || printf '\033[1;36m%s\033[0m\n' "$*"; }
pass() { command -v gum >/dev/null 2>&1 && gum style --foreground 46 -- "PASS $*" || printf '\033[1;32mPASS\033[0m %s\n' "$*"; P=$((P + 1)); }
fail() { command -v gum >/dev/null 2>&1 && gum style --foreground 196 -- "FAIL $*" || printf '\033[1;31mFAIL\033[0m %s\n' "$*"; F=$((F + 1)); }
skip() { command -v gum >/dev/null 2>&1 && gum style --foreground 214 -- "SKIP $*" || printf '\033[1;33mSKIP\033[0m %s\n' "$*"; }
P=0; F=0

say "reconcile-litellm-ollama-fleet — Ollama GPU fleet rotation guard"

# The reconciler delegates its YAML round-trip to python3 + pyyaml; a box without both cannot run it
# (or its contract), so skip honestly rather than false-fail (same convention as test-command-not-found.sh).
if ! command -v python3 >/dev/null 2>&1 || ! python3 -c 'import yaml' 2>/dev/null; then
  skip "reconciler needs python3 + pyyaml"
  say "reconcile-litellm-ollama-fleet: $P passed, $F failed"
  exit 0
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
CFG="$TMP/config.staged.yaml"

fact() { printf '%s\n' "$FACTS" | awk -v k="$1" '$1 == k { print $2; exit }'; }

# Read back structural facts from the resulting YAML (COUNT + the last entry's fields).
facts_of() {
  python3 - "$1" <<'PY'
import sys
import yaml

with open(sys.argv[1]) as fh:
    data = yaml.safe_load(fh) or {}
models = data.get("model_list", [])
print("COUNT", len(models))
if models:
    last = models[-1]
    print("LAST_NAME", last.get("model_name"))
    lp = last.get("litellm_params", {})
    print("LAST_API_BASE", lp.get("api_base"))
    print("LAST_API_KEY", lp.get("api_key"))
    print("LAST_RPM", lp.get("rpm"))
    print("LAST_MODEL", lp.get("model"))
    print("LAST_IN_COST", lp.get("input_cost_per_token"))
    print("LAST_TIMEOUT", lp.get("timeout"))
    print("LAST_STREAM_TIMEOUT", lp.get("stream_timeout"))
    print("LAST_MAX_PAR", lp.get("max_parallel_requests"))
    print("LAST_NUM_CTX", lp.get("num_ctx"))
    mi = last.get("model_info", {}) or {}
    print("LAST_INFO_ID", mi.get("id", ""))
    print("LAST_TAGS", ",".join(mi.get("tags") or []))
PY
}

# --- 1. adds only the templated alias; skips non-template models ---
cat > "$CFG" <<'YAML'
model_list:
  - model_name: local-llm
    litellm_params:
      model: ollama_chat/qwen2.5:7b-instruct
      api_base: http://existing:11434
      num_ctx: 32768
  - model_name: remote-only
    litellm_params:
      model: deepseek/deepseek-chat
YAML
out="$(bash "$RECONCILE" "$CFG" --offline-stage --api-base https://ollama.example.test --rpm 40)"
FACTS="$(facts_of "$CFG")"
[ "$out" = "1" ] && pass "adds exactly one deployment for the templated alias" || fail "expected 1 added, got '$out'"
[ "$(fact COUNT)" = "3" ] && pass "appends one entry (2 -> 3), never duplicates the non-template model" || fail "expected 3 entries, got '$(fact COUNT)'"
[ "$(fact LAST_NAME)" = "local-llm" ] && pass "added entry is the templated alias (local-llm)" || fail "added entry is '$(fact LAST_NAME)'"
[ "$(fact LAST_API_BASE)" = "https://ollama.example.test" ] && pass "added entry points at the authenticated origin" || fail "added api_base is '$(fact LAST_API_BASE)'"
[ "$(fact LAST_API_KEY)" = "os.environ/OLLAMA_GATEWAY_TOKEN" ] && pass "added entry uses the OLLAMA_GATEWAY_TOKEN env ref (no inline secret)" || fail "added api_key is '$(fact LAST_API_KEY)'"
[ "$(fact LAST_RPM)" = "40" ] && pass "added entry carries the requested rpm (40)" || fail "added rpm is '$(fact LAST_RPM)'"
[ "$(fact LAST_IN_COST)" = "0.0" ] && pass "added entry pins input_cost_per_token to 0.0" || fail "added input_cost_per_token is '$(fact LAST_IN_COST)'"
[ "$(fact LAST_TIMEOUT)" = "180" ] && pass "added entry defaults timeout to 180s" || fail "added timeout is '$(fact LAST_TIMEOUT)'"
[ "$(fact LAST_STREAM_TIMEOUT)" = "45" ] && pass "added entry defaults stream_timeout to 45s" || fail "added stream_timeout is '$(fact LAST_STREAM_TIMEOUT)'"
[ "$(fact LAST_TAGS)" = "local,ollama,gpu" ] && pass "added entry tags deployment as local,ollama,gpu" || fail "added tags are '$(fact LAST_TAGS)'"
[ "$(fact LAST_MAX_PAR)" = "2" ] && pass "added entry matches the origin concurrency cap" || fail "added max_parallel_requests is '$(fact LAST_MAX_PAR)'"
[ "$(fact LAST_NUM_CTX)" = "4096" ] && pass "added entry caps the inherited context at the origin limit" || fail "added num_ctx is '$(fact LAST_NUM_CTX)'"

# --- 2. idempotent for an already-enrolled origin ---
cat > "$CFG" <<'YAML'
model_list:
  - model_name: local-llm
    litellm_params:
      model: ollama_chat/qwen2.5:7b-instruct
      api_base: https://ollama.example.test
YAML
before="$(cat "$CFG")"
out="$(bash "$RECONCILE" "$CFG" --offline-stage --api-base https://ollama.example.test --rpm 60)"
[ "$out" = "0" ] && pass "already-enrolled origin returns 0 (no re-add)" || fail "expected 0 for enrolled origin, got '$out'"
[ "$(cat "$CFG")" = "$before" ] && pass "idempotent: enrolled origin leaves the config byte-for-byte unchanged" || fail "enrolled origin rewrote the config"

# --- 3. adds nothing when no eligible template exists ---
cat > "$CFG" <<'YAML'
model_list:
  - model_name: remote-only
    litellm_params:
      model: deepseek/deepseek-chat
YAML
out="$(bash "$RECONCILE" "$CFG" --offline-stage --api-base https://ollama.example.test --rpm 60)"
FACTS="$(facts_of "$CFG")"
[ "$out" = "0" ] && pass "no eligible qwen template -> 0 added" || fail "expected 0 when no template, got '$out'"
[ "$(fact COUNT)" = "1" ] && pass "no eligible template leaves the list at 1 entry (nothing invented)" || fail "expected 1 entry, got '$(fact COUNT)'"

# --- 4. supports explicit --template-model and derives unique model_info.id ---
cat > "$CFG" <<'YAML'
model_list:
  - model_name: ollama-coder
    litellm_params:
      model: ollama_chat/qwen2.5-coder:14b
      api_base: https://ollama-legion.example.test
    model_info:
      id: ollama-coder-legion-rtx4080
      description: Legion RTX 4080 node
YAML
out="$(bash "$RECONCILE" "$CFG" --offline-stage --api-base https://ollama-omen.example.test --rpm 60 --template-model ollama_chat/qwen2.5-coder:14b)"
FACTS="$(facts_of "$CFG")"
[ "$out" = "1" ] && pass "supports explicit --template-model (qwen2.5-coder:14b)" || fail "expected 1 added for explicit template-model, got '$out'"
[ "$(fact LAST_MODEL)" = "ollama_chat/qwen2.5-coder:14b" ] && pass "added deployment preserves requested template model" || fail "added model is '$(fact LAST_MODEL)'"
[ "$(fact LAST_INFO_ID)" = "ollama-coder-ollama-omen-example-test" ] && pass "derives unique model_info.id per enrolled origin" || fail "unexpected LAST_INFO_ID '$(fact LAST_INFO_ID)'"

catalog="$TMP/active.yaml"
cp "$CFG" "$catalog"
before="$(cat "$catalog")"
if bash "$RECONCILE" "$catalog" --api-base https://plan.example.test --rpm 20 >/dev/null 2>&1 ||
  bash "$RECONCILE" "$catalog" --offline-stage --api-base https://plan.example.test --rpm 20 >/dev/null 2>&1; then
  fail "active catalog accepted an unverified write"
else
  pass "active catalog rejects missing mode and offline activation"
fi
out="$(bash "$RECONCILE" "$catalog" --plan --api-base https://plan.example.test --rpm 20 --template-model ollama_chat/qwen2.5-coder:14b)"
if [[ "$out" == 1 && "$(cat "$catalog")" == "$before" ]]; then
  pass "plan reports additions and leaves the active catalog unchanged"
else
  fail "plan did not preserve the active catalog"
fi

if python3 - "$RECONCILE" "$CFG" <<'PY_LOCK'
import fcntl
import os
from pathlib import Path
import subprocess
import sys

script, name = sys.argv[1:]
catalog = Path(name)
original = catalog.read_bytes()
catalog.chmod(0o640)
command = ["bash", script, name, "--api-base", "https://new-fixture.example.test",
           "--rpm", "60", "--offline-stage", "--template-model", "ollama_chat/qwen2.5-coder:14b"]

directory = os.open(catalog.parent, os.O_RDONLY | os.O_DIRECTORY)
try:
    fcntl.flock(directory, fcntl.LOCK_EX | fcntl.LOCK_NB)
    result = subprocess.run(command, text=True, capture_output=True, timeout=10)
    assert result.returncode != 0
    assert "another catalog reconciliation is active" in result.stderr
    assert catalog.read_bytes() == original
finally:
    os.close(directory)

result = subprocess.run(command, text=True, capture_output=True, timeout=10, check=True)
assert result.stdout.strip() == "1"
assert catalog.stat().st_mode & 0o777 == 0o640
PY_LOCK
then
  pass "concurrent writer is rejected and retry preserves catalog mode"
else
  fail "catalog writer lock fixture failed"
fi

if command -v node >/dev/null 2>&1; then
  if node --input-type=module - "$RECONCILE" "$CFG" <<'JS'
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const [script, config] = process.argv.slice(2);
const catalog = "model_list:\n  - model_name: local\n    litellm_params:\n      model: ollama_chat/qwen2.5:7b-instruct\n";
let preflightStatus = 403;
let preflightDenial = "Unauthorized: valid Bearer token required";
let status = 503;
let busy = 0;
let modelStatus = 403;
let receivedModel;
let requests = 0;
let authenticatedRequests = 0;
let receivedRoute;
let receivedAuth;
const server = createServer(async (request, response) => {
  requests++;
  receivedRoute = request.url;
  receivedAuth = request.headers.authorization;
  if (!receivedAuth) {
    response.writeHead(preflightStatus, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ error: preflightDenial }));
    return;
  }
  authenticatedRequests++;
  if (request.url === "/api/show") {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    receivedModel = JSON.parse(Buffer.concat(chunks).toString()).model;
    response.writeHead(modelStatus, { "Content-Type": "application/json" });
    response.end("{}");
    return;
  }
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify({ available: status === 200, draining: status === 503, inFlight: busy }));
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
async function reconcile(approved) {
  const child = spawn("bash", [script, config, "--api-base", origin, "--rpm", "20", "--require-ready"], {
    env: { ...process.env, OLLAMA_GATEWAY_TOKEN: "fixture-token", OLLAMA_GATEWAY_ADMISSION_ORIGINS: approved },
    stdio: "ignore",
  });
  return (await once(child, "close"))[0];
}
try {
  writeFileSync(config, catalog);
  assert.equal(await reconcile(""), 2);
  assert.equal(requests, 0);
  for (preflightStatus of [403, 302, 200]) {
    assert.equal(await reconcile(origin), 2);
    assert.equal(readFileSync(config, "utf8"), catalog);
    assert.equal(authenticatedRequests, 0);
  }
  preflightStatus = 401;
  preflightDenial = "Unexpected gateway response";
  assert.equal(await reconcile(origin), 2);
  assert.equal(authenticatedRequests, 0);
  preflightDenial = "Unauthorized: valid Bearer token required";
  assert.equal(await reconcile(origin), 2);
  assert.equal(authenticatedRequests, 1);
  assert.equal(readFileSync(config, "utf8"), catalog);
  status = 200;
  busy = 2;
  assert.equal(await reconcile(origin), 2);
  assert.equal(readFileSync(config, "utf8"), catalog);
  busy = 1;
  assert.equal(await reconcile(origin), 2);
  assert.equal(readFileSync(config, "utf8"), catalog);
  modelStatus = 200;
  assert.equal(await reconcile(origin), 0);
  assert.ok(readFileSync(config, "utf8").includes(origin));
  assert.equal(receivedRoute, "/api/show");
  assert.equal(receivedModel, "qwen2.5:7b-instruct");
  assert.equal(receivedAuth, "Bearer fixture-token");
} finally {
  server.close();
}
JS
  then
    pass "ready gate withholds bearer on edge challenge and leaves drained, saturated, or model-excluded origins unchanged"
  else
    fail "ready gate fixture failed"
  fi
else
  skip "ready gate fixture needs Node.js"
fi

say "reconcile-litellm-ollama-fleet: $P passed, $F failed"
[ "$F" -eq 0 ]
