#!/usr/bin/env bash
# Reconcile an authenticated Ollama origin into an existing LiteLLM model catalog.
#
# This is an internal development/fleet integration. It intentionally does not wire
# LiteLLM into the customer-facing aid runtime.
set -euo pipefail

usage() {
  cat >&2 <<'EOF'
Usage: reconcile-litellm-ollama-fleet.sh CONFIG --api-base URL --rpm NUMBER [--template-model MODEL] MODE

Adds one deployment per model alias that already has an exact template
(default: ollama_chat/qwen2.5:7b-instruct). Prints the number added.

--require-ready first verifies the unauthenticated origin response, then checks
/admissionz and the selected local model with OLLAMA_GATEWAY_TOKEN. Set
OLLAMA_GATEWAY_ADMISSION_ORIGINS to a comma-separated list of trusted
origins before running from the gateway network.
--plan prints the count without modifying the catalog.
--offline-stage edits only a disposable *.staged.yaml catalog copy.
EOF
}

die() {
  printf 'reconcile-litellm-ollama-fleet: %s\n' "$*" >&2
  exit 2
}

[ "$#" -ge 1 ] || { usage; exit 2; }
config=$1
shift
api_base=
rpm=
template_model=
mode=

while [ "$#" -gt 0 ]; do
  case "$1" in
    --api-base)
      [ -z "$api_base" ] || die '--api-base may be specified only once'
      [ "$#" -ge 2 ] || die '--api-base requires a value'
      api_base=$2
      shift 2
      ;;
    --rpm)
      [ -z "$rpm" ] || die '--rpm may be specified only once'
      [ "$#" -ge 2 ] || die '--rpm requires a value'
      rpm=$2
      shift 2
      ;;
    --template-model)
      [ -z "$template_model" ] || die '--template-model may be specified only once'
      [ "$#" -ge 2 ] || die '--template-model requires a value'
      template_model=$2
      shift 2
      ;;
    --require-ready|--plan|--offline-stage)
      [ -z "$mode" ] || die 'select exactly one catalog mode'
      mode=$1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *) die "unknown argument: $1" ;;
  esac
done

[ -n "$template_model" ] || template_model="ollama_chat/qwen2.5:7b-instruct"

[ -n "$mode" ] || die 'select --require-ready, --plan, or --offline-stage'
if [ "$mode" = --offline-stage ]; then
  case "$config" in
    *.staged.yaml) ;;
    *) die '--offline-stage requires a *.staged.yaml catalog copy' ;;
  esac
fi

[ -n "$api_base" ] || die '--api-base is required'
[ -n "$rpm" ] || die '--rpm is required'
[ -f "$config" ] || die "config is not a regular file: $config"
[ ! -L "$config" ] || die 'refusing to replace a symbolic-link config'
command -v python3 >/dev/null 2>&1 || die 'python3 is required'
python3 -c 'import yaml' >/dev/null 2>&1 || die 'the Python yaml module is required'

case "$rpm" in
  ''|*[!0-9]*) die '--rpm must be an integer from 1 through 10000' ;;
esac
[ "$rpm" -ge 1 ] && [ "$rpm" -le 10000 ] || die '--rpm must be an integer from 1 through 10000'

# Remote origins must use TLS. Plain HTTP is accepted only for loopback, which
# retains support for a locally bound Ollama daemon without weakening fleet links.
case "$api_base" in
  https://?*|http://localhost:*|http://127.0.0.1:*|http://\[::1\]:*) ;;
  *) die '--api-base must be an https URL or an explicit HTTP loopback URL' ;;
esac
case "$api_base" in
  *[[:space:]]*|*'#'*|*'?'*) die '--api-base contains unsupported URL characters' ;;
esac

if [ "$mode" = --require-ready ]; then
  command -v node >/dev/null 2>&1 || die 'node is required for the admission probe'
  node --input-type=module - "$api_base" "$template_model" <<'JS_PROBE'
const reject = (message) => {
  console.error("reconcile-litellm-ollama-fleet: " + message);
  process.exit(2);
};
let requested;
try {
  requested = new URL(process.argv[2]);
} catch {
  reject("invalid admission origin");
}
const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(requested.hostname);
const approved = (process.env.OLLAMA_GATEWAY_ADMISSION_ORIGINS ?? "").split(",").map(value => value.trim());
if (process.argv[2] !== requested.origin ||
    !approved.includes(requested.origin) ||
    !(requested.protocol === "https:" || (requested.protocol === "http:" && loopback))) {
  reject("admission probe requires an explicitly approved origin");
}
const token = process.env.OLLAMA_GATEWAY_TOKEN;
if (!token) reject("OLLAMA_GATEWAY_TOKEN is required for the admission probe");
const model = /^ollama(?:_chat)?\/([a-z0-9][a-z0-9_.:/-]{0,127})$/.exec(process.argv[3])?.[1];
if (!model) reject("the admission probe requires a named Ollama template model");
const headers = { Authorization: "Bearer " + token };
const signal = AbortSignal.timeout(5000);
const admissionUrl = new URL("/admissionz", requested);
try {
  const anonymous = await fetch(admissionUrl, { redirect: "manual", signal });
  if (anonymous.status !== 401 ||
      !/^application\/json(?:[; ]|$)/i.test(anonymous.headers.get("content-type") ?? "")) {
    await anonymous.body?.cancel();
    reject("origin preflight did not reach the bearer boundary (HTTP " + anonymous.status + "); no origin credential sent");
  }
  const denial = await anonymous.json().catch(() => null);
  if (denial?.error !== "Unauthorized: valid Bearer token required") {
    reject("origin preflight did not return the expected bearer denial; no origin credential sent");
  }
} catch {
  reject("origin preflight transport failed; no origin credential sent");
}
try {
  const response = await fetch(admissionUrl, {
    headers,
    redirect: "error",
    signal,
  });
  if (response.status !== 200) reject("origin admission returned HTTP " + response.status);
  const status = await response.json();
  if (status?.available !== true || status?.draining !== false ||
      !Number.isSafeInteger(status?.inFlight) || status.inFlight < 0 || status.inFlight >= 2) {
    reject("origin admission did not report ready");
  }
  const modelStatus = await fetch(new URL("/api/show", requested), {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ model }),
    redirect: "error",
    signal,
  });
  await modelStatus.body?.cancel();
  if (modelStatus.status !== 200 ||
      !/^application\/json(?:[; ]|$)/i.test(modelStatus.headers.get("content-type") ?? "")) {
    reject("origin did not admit the selected model (HTTP " + modelStatus.status + ")");
  }
} catch {
  reject("authenticated origin admission probe failed");
}
JS_PROBE
fi

python3 - "$config" "$api_base" "$rpm" "$template_model" "$mode" <<'PY'
import copy
import fcntl
import os
import re
import stat
import sys
import tempfile
from urllib.parse import urlparse

import yaml

path, api_base, rpm_text, template_model, mode = sys.argv[1:]
rpm = int(rpm_text)
host_part = urlparse(api_base).hostname or api_base
origin_slug = re.sub(r"[^a-z0-9]+", "-", host_part.lower()).strip("-") or "node"

directory = os.path.dirname(os.path.abspath(path))
try:
    directory_descriptor = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    fcntl.flock(directory_descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
except BlockingIOError:
    raise SystemExit("reconcile-litellm-ollama-fleet: another catalog reconciliation is active")
except OSError:
    raise SystemExit("reconcile-litellm-ollama-fleet: cannot lock the catalog directory")

def revision(details):
    return (details.st_dev, details.st_ino, details.st_size,
            details.st_mtime_ns, details.st_ctime_ns)

try:
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(descriptor, "r", encoding="utf-8") as stream:
        original = os.fstat(stream.fileno())
        if not stat.S_ISREG(original.st_mode):
            raise SystemExit("reconcile-litellm-ollama-fleet: catalog must be a regular file")
        document = yaml.safe_load(stream)
except (OSError, UnicodeError, yaml.YAMLError):
    raise SystemExit("reconcile-litellm-ollama-fleet: cannot read valid catalog YAML")

if not isinstance(document, dict):
    raise SystemExit("reconcile-litellm-ollama-fleet: YAML root must be a mapping")
models = document.get("model_list")
if not isinstance(models, list):
    raise SystemExit("reconcile-litellm-ollama-fleet: model_list must be a list")

templates = {}
enrolled_aliases = set()
for index, entry in enumerate(models):
    if not isinstance(entry, dict):
        raise SystemExit(f"reconcile-litellm-ollama-fleet: model_list[{index}] must be a mapping")
    alias = entry.get("model_name")
    params = entry.get("litellm_params")
    if not isinstance(alias, str) or not alias.strip():
        raise SystemExit(f"reconcile-litellm-ollama-fleet: model_list[{index}].model_name must be a non-empty string")
    if not isinstance(params, dict):
        raise SystemExit(f"reconcile-litellm-ollama-fleet: model_list[{index}].litellm_params must be a mapping")
    if params.get("api_base") == api_base:
        enrolled_aliases.add(alias)
    if params.get("model") == template_model and alias not in templates:
        templates[alias] = entry

additions = []
for alias, template in templates.items():
    if alias in enrolled_aliases:
        continue
    deployment = copy.deepcopy(template)
    deployment["model_name"] = alias
    params = deployment["litellm_params"]
    params["model"] = template_model
    params["api_base"] = api_base
    params["api_key"] = "os.environ/OLLAMA_GATEWAY_TOKEN"
    params["rpm"] = rpm
    params.setdefault("input_cost_per_token", 0.0)
    params.setdefault("output_cost_per_token", 0.0)
    # Fleet origins enforce two active requests for the entire node.
    params["max_parallel_requests"] = 2
    model_info = deployment.setdefault("model_info", {})
    if isinstance(model_info, dict):
        if model_info.get("mode") == "embedding":
            params.setdefault("timeout", 45)
        else:
            params.setdefault("timeout", 180)
            params.setdefault("stream_timeout", 45)
            if "qwen2.5" in template_model:
                context = params.get("num_ctx", 4096)
                if type(context) is not int or context < 1:
                    raise SystemExit(f"reconcile-litellm-ollama-fleet: invalid num_ctx for {alias}")
                params["num_ctx"] = min(context, 4096)
        if "id" in model_info:
            model_info["id"] = f"{alias}-{origin_slug}"
        model_info.setdefault("tags", ["local", "ollama", "gpu"])
        model_info.pop("description", None)
    additions.append(deployment)

if mode == "--plan" or not additions:
    print(len(additions))
    raise SystemExit(0)

models.extend(additions)
temporary_path = ""
try:
    descriptor, temporary_path = tempfile.mkstemp(prefix=".litellm-reconcile-", suffix=".yaml", dir=directory)
    with os.fdopen(descriptor, "w", encoding="utf-8") as stream:
        yaml.safe_dump(document, stream, sort_keys=False, allow_unicode=True)
        stream.flush()
        created = os.fstat(stream.fileno())
        if (created.st_uid, created.st_gid) != (original.st_uid, original.st_gid):
            os.fchown(stream.fileno(), original.st_uid, original.st_gid)
        os.fchmod(stream.fileno(), stat.S_IMODE(original.st_mode))
        os.fsync(stream.fileno())
    if revision(os.stat(path, follow_symlinks=False)) != revision(original):
        raise SystemExit("reconcile-litellm-ollama-fleet: catalog changed before activation")
    os.replace(temporary_path, path)
    temporary_path = ""
    os.fsync(directory_descriptor)
finally:
    if temporary_path:
        try:
            os.unlink(temporary_path)
        except FileNotFoundError:
            pass

print(len(additions))
PY
