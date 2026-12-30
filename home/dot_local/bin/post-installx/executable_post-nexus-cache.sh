#!/usr/bin/env bash
# @file executable_post-nexus-cache.sh
# @description Provision the 3-tier pass-through caching proxy architecture:
#   Tier 1: Local loopback caching proxy daemon (http://127.0.0.1:4880, ~/.cache/megabyte/local-proxy)
#   Tier 2: Central fleet Sonatype Nexus pass-through proxy (https://nexus.megabyte.space / https://registry.megabyte.space)
#   Tier 3: Canonical upstream registries (npmjs.org, pypi.org, proxy.golang.org, crates.io, maven.org, archive.ubuntu.com)
set -euo pipefail

log_info() { printf '\033[0;34mINFO\033[0m %s\n' "$*"; }
log_warn() { printf '\033[0;33mWARN\033[0m %s\n' "$*"; }

if [[ "${INSTALL_DOCTOR_NEXUS_CACHE:-0}" != "1" ]]; then
  log_info "Nexus/local proxy integration is lazy; set INSTALL_DOCTOR_NEXUS_CACHE=1 to configure it."
  exit 0
fi


proxy_launcher="$HOME/.local/bin/megabyte-local-proxy"
proxy_source="$HOME/.local/bin/megabyte-local-proxy.ts"
if [[ ! -x "$proxy_launcher" || ! -f "$proxy_source" ]]; then
  log_warn "Apply the managed Nexus proxy artifacts before configuring package clients."
  exit 20
fi

LOCAL_PROXY_HOST="127.0.0.1"
LOCAL_PROXY_PORT="${MEGABYTE_LOCAL_PROXY_PORT:-4880}"
LOCAL_PROXY_BASE="http://${LOCAL_PROXY_HOST}:${LOCAL_PROXY_PORT}"
NEXUS_BASE="${MEGABYTE_NEXUS_URL:-https://nexus.megabyte.space}"
REGISTRY_HOST="${MEGABYTE_REGISTRY_HOST:-https://registry.megabyte.space}"
CACHE_ROOT="${XDG_CACHE_HOME:-$HOME/.cache}/megabyte"
BACKUP_DIR="${CACHE_ROOT}/config-backups/$(date +%Y%m%d-%H%M%S)"

mkdir -p \
  "${CACHE_ROOT}/local-proxy/blobs" \
  "${CACHE_ROOT}/local-proxy/meta" \
  "${CACHE_ROOT}/local-proxy/logs" \
  "${CACHE_ROOT}/packages/npm" \
  "${CACHE_ROOT}/packages/pnpm" \
  "${CACHE_ROOT}/packages/yarn" \
  "${CACHE_ROOT}/packages/bun" \
  "${CACHE_ROOT}/packages/pip" \
  "${CACHE_ROOT}/packages/uv" \
  "${CACHE_ROOT}/packages/poetry" \
  "${CACHE_ROOT}/packages/cargo" \
  "${CACHE_ROOT}/packages/gomod" \
  "${CACHE_ROOT}/packages/m2" \
  "${CACHE_ROOT}/packages/gradle" \
  "${CACHE_ROOT}/build/go-build" \
  "${CACHE_ROOT}/build/ccache" \
  "${CACHE_ROOT}/build/sccache" \
  "${CACHE_ROOT}/build/buildkit" \
  "${CACHE_ROOT}/ai/huggingface/hub" \
  "${CACHE_ROOT}/ai/torch" \
  "${CACHE_ROOT}/ai/vllm" \
  "${CACHE_ROOT}/ai/langfuse-spool" \
  "${CACHE_ROOT}/agents/opencode" \
  "${CACHE_ROOT}/agents/claude" \
  "${CACHE_ROOT}/agents/codex" \
  "${CACHE_ROOT}/agents/cua" \
  "$HOME/.config/shell" \
  "$HOME/.config/npm" \
  "$HOME/.config/pnpm" \
  "$HOME/.config/maven" \
  "$HOME/.local/share/cargo" \
  "$HOME/.local/share/gradle" \
  "$HOME/.local/bin"

backup_if_exists() {
  local target="$1"
  if [[ -f "$target" ]]; then
    mkdir -p "$BACKUP_DIR"
    cp -a "$target" "$BACKUP_DIR/$(basename "$target").$(cksum "$target" | awk '{print $1}')"
  fi
}

# Resolve an absolute Node binary so sudo-elevated mutators and systemd units can
# invoke `node --experimental-strip-types` without depending on the caller's PATH.
resolve_node_bin() {
  local candidate
  for candidate in /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.local/share/mise/shims/node" "$HOME/.local/bin/node"; do
    if [[ -x "$candidate" ]]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  command -v node 2>/dev/null || return 1
}
NODE_BIN="$(resolve_node_bin || echo node)"

# Activate an existing managed service without rewriting its unit or environment.
case "$(uname -s)" in
  Darwin)
    domain="gui/$(id -u)"
    label=space.megabyte.local-proxy
    plist="$HOME/Library/LaunchAgents/$label.plist"
    if ! launchctl print "$domain/$label" >/dev/null 2>&1; then
      [[ -f "$plist" ]] || { log_warn "The managed Nexus LaunchAgent is unavailable."; exit 20; }
      launchctl bootstrap "$domain" "$plist"
    fi
    ;;
  Linux)
    unit=megabyte-local-proxy.service
    system_active=0
    user_active=0
    if systemctl is-active --quiet "$unit"; then system_active=1; fi
    if systemctl --user is-active --quiet "$unit"; then user_active=1; fi
    if (( system_active && user_active )); then
      log_warn "Multiple Nexus proxy service owners are active."
      exit 20
    fi
    if (( ! system_active && ! user_active )); then
      if [[ $(systemctl show -p LoadState --value "$unit" 2>/dev/null || true) == loaded ]]; then
        if (( EUID == 0 )); then systemctl enable --now "$unit"; else sudo -n systemctl enable --now "$unit"; fi
      elif [[ $(systemctl --user show -p LoadState --value "$unit" 2>/dev/null || true) == loaded ]]; then
        systemctl --user enable --now "$unit"
      else
        log_warn "The managed Nexus proxy systemd unit is unavailable."
        exit 20
      fi
    fi
    ;;
  *)
    log_warn "The managed Nexus proxy has no service owner on this platform."
    exit 20
    ;;
esac

proxy_ready() {
  curl --disable --noproxy '*' --silent --fail --max-time 2 --max-filesize 8192 "${LOCAL_PROXY_BASE}/healthz" |
    "$NODE_BIN" -e '
      const fs = require("node:fs");
      const expected = new URL(process.argv[2]).href;
      try {
        const state = JSON.parse(fs.readFileSync(0, "utf8"));
        if (state.status === "ok" && state.local_proxy === process.argv[1] &&
            new URL(state.nexus_upstream).href === expected) process.exit(0);
      } catch {}
      process.exit(1);
    ' "$LOCAL_PROXY_BASE" "$NEXUS_BASE"
}

ready=0
for _ in {1..10}; do
  if proxy_ready; then ready=1; break; fi
  sleep 0.3
done
if (( ! ready )); then
  log_warn "Managed Nexus proxy did not report the expected route. Package client configuration was preserved."
  exit 20
fi

# 3. Install shell environment file (mirrors home/dot_config/shell/megabyte-cache.sh.tmpl)
cat <<EOF > "$HOME/.config/shell/megabyte-cache.sh"
export XDG_CACHE_HOME="\${XDG_CACHE_HOME:-\$HOME/.cache}"
export MEGABYTE_CACHE_ROOT="\${XDG_CACHE_HOME}/megabyte"
export MEGABYTE_LOCAL_PROXY_URL="\${MEGABYTE_LOCAL_PROXY_URL:-${LOCAL_PROXY_BASE}}"
export MEGABYTE_NEXUS_URL="\${MEGABYTE_NEXUS_URL:-${NEXUS_BASE}}"
export npm_config_cache="\${MEGABYTE_CACHE_ROOT}/packages/npm"
export npm_config_registry="\${MEGABYTE_NEXUS_NPM_REGISTRY:-\${MEGABYTE_LOCAL_PROXY_URL}/repository/npm-group/}"
export YARN_CACHE_FOLDER="\${MEGABYTE_CACHE_ROOT}/packages/yarn"
export BUN_INSTALL_CACHE_DIR="\${MEGABYTE_CACHE_ROOT}/packages/bun"
export PIP_CACHE_DIR="\${MEGABYTE_CACHE_ROOT}/packages/pip"
export PIP_INDEX_URL="\${MEGABYTE_NEXUS_PYPI_URL:-\${MEGABYTE_LOCAL_PROXY_URL}/repository/pypi-group/simple/}"
export UV_CACHE_DIR="\${MEGABYTE_CACHE_ROOT}/packages/uv"
export UV_INDEX_URL="\${MEGABYTE_NEXUS_PYPI_URL:-\${MEGABYTE_LOCAL_PROXY_URL}/repository/pypi-group/simple}"
export UV_INSECURE_HOST="127.0.0.1:${LOCAL_PROXY_PORT}"
export POETRY_CACHE_DIR="\${MEGABYTE_CACHE_ROOT}/packages/poetry"
export GOMODCACHE="\${MEGABYTE_CACHE_ROOT}/packages/gomod"
export GOPROXY="\${MEGABYTE_NEXUS_GOPROXY:-\${MEGABYTE_LOCAL_PROXY_URL}/repository/go-group/,https://proxy.golang.org,direct}"
export GRADLE_USER_HOME="\${MEGABYTE_CACHE_ROOT}/packages/gradle"
export GOCACHE="\${MEGABYTE_CACHE_ROOT}/build/go-build"
export CCACHE_DIR="\${MEGABYTE_CACHE_ROOT}/build/ccache"
export SCCACHE_DIR="\${MEGABYTE_CACHE_ROOT}/build/sccache"
export HF_HOME="\${MEGABYTE_CACHE_ROOT}/ai/huggingface"
export HF_HUB_CACHE="\${MEGABYTE_CACHE_ROOT}/ai/huggingface/hub"
export TORCH_HOME="\${MEGABYTE_CACHE_ROOT}/ai/torch"
export VLLM_CACHE_ROOT="\${MEGABYTE_CACHE_ROOT}/ai/vllm"
export MEGABYTE_AGENT_CACHE_DIR="\${MEGABYTE_CACHE_ROOT}/agents"
export LANGFUSE_TIMEOUT_MS="\${LANGFUSE_TIMEOUT_MS:-2500}"
export LANGFUSE_FAIL_OPEN="\${LANGFUSE_FAIL_OPEN:-true}"
export LANGFUSE_FLUSH_AT="\${LANGFUSE_FLUSH_AT:-10}"
export LANGFUSE_SPOOL_DIR="\${LANGFUSE_SPOOL_DIR:-\${MEGABYTE_CACHE_ROOT}/ai/langfuse-spool}"
EOF

for rc in "$HOME/.bashrc" "$HOME/.zshrc" "$HOME/.profile"; do
  if [[ -f "$rc" ]] && ! grep -q "megabyte-cache.sh" "$rc" 2>/dev/null; then
    # shellcheck disable=SC2016 # Write the runtime HOME expression literally into the target rc file.
    printf '\n# Megabyte Nexus & Scoped Cache Configuration\n[ -f "$HOME/.config/shell/megabyte-cache.sh" ] && . "$HOME/.config/shell/megabyte-cache.sh"\n' >> "$rc"
  fi
done

# 4. npm / pnpm / yarn / bun (both ~/.npmrc and XDG ~/.config/npm/npmrc).
#    Keep client-specific settings in each client's own configuration.
for npmrc_target in "$HOME/.npmrc" "$HOME/.config/npm/npmrc"; do
  backup_if_exists "$npmrc_target"
  touch "$npmrc_target"
  "$NODE_BIN" -e '
const fs = require("node:fs");
const [file, reg, cache] = process.argv.slice(1);
let lines = [];
try { lines = fs.readFileSync(file, "utf8").split(/\r?\n/); } catch {}
const filtered = lines.filter((l) => l && !/^(registry=|cache=|store-dir=)/.test(l));
filtered.push("registry=" + reg, "cache=" + cache);
fs.writeFileSync(file, filtered.join("\n") + "\n");
' "$npmrc_target" "${LOCAL_PROXY_BASE}/repository/npm-group/" "${CACHE_ROOT}/packages/npm" || log_warn "npmrc update skipped for $npmrc_target"
done

yarn_version=$(yarn --version 2>/dev/null || true)
if [[ "$yarn_version" =~ ^1\.[0-9]+\.[0-9]+ ]]; then
  "$NODE_BIN" -e '
const fs = require("node:fs");
const path = require("node:path");
const [file, registry, cache] = process.argv.slice(1);
const current = fs.lstatSync(file, { throwIfNoEntry: false });
if (current && !current.isFile()) throw new Error("Expected a regular Yarn Classic configuration file");
const source = current ? fs.readFileSync(file, "utf8") : "";
const rows = [];
if (!/^\s*(?:registry|"registry")\s+/m.test(source)) rows.push("registry " + JSON.stringify(registry));
if (!/^\s*(?:cache-folder|"cache-folder")\s+/m.test(source)) rows.push("cache-folder " + JSON.stringify(cache));
if (rows.length === 0) process.exit(0);
const directory = fs.mkdtempSync(path.join(path.dirname(file), ".yarnrc-"));
const candidate = path.join(directory, "config");
try {
  const updated = source + (source && !source.endsWith("\n") ? "\n" : "") + rows.join("\n") + "\n";
  fs.writeFileSync(candidate, updated, { mode: current ? current.mode & 0o777 : 0o600, flag: "wx" });
  if (current) {
    const latest = fs.lstatSync(file);
    if (!latest.isFile() || latest.ino !== current.ino || fs.readFileSync(file, "utf8") !== source) {
      throw new Error("Yarn Classic configuration changed");
    }
    fs.chmodSync(candidate, current.mode & 0o777);
    fs.renameSync(candidate, file);
  } else {
    fs.linkSync(candidate, file);
  }
} finally {
  if (fs.existsSync(candidate)) fs.unlinkSync(candidate);
  fs.rmdirSync(directory);
}
' "$HOME/.yarnrc" "${LOCAL_PROXY_BASE}/repository/npm-group/" "${CACHE_ROOT}/packages/yarn" ||
    log_warn "Yarn Classic configuration update skipped"
fi

pnpm_version=$(pnpm --version 2>/dev/null || true)
if [[ "$pnpm_version" =~ ^([0-9]+)\. ]] && (( BASH_REMATCH[1] >= 12 )); then
  if pnpm_config=$(pnpm config get globalconfig) && [[ "$pnpm_config" == /* ]]; then
    backup_if_exists "$pnpm_config"
    pnpm config set --global storeDir "${CACHE_ROOT}/packages/pnpm" ||
      log_warn "pnpm global storeDir update failed"
  else
    log_warn "unable to resolve the pnpm global config path"
  fi
else
  backup_if_exists "$HOME/.config/pnpm/rc"
  "$NODE_BIN" -e '
const fs = require("node:fs");
const [file, store] = process.argv.slice(1);
let lines = [];
try { lines = fs.readFileSync(file, "utf8").split(/\r?\n/); } catch {}
const filtered = lines.filter((l) => l && !/^store-dir=/.test(l));
filtered.push("store-dir=" + store);
fs.writeFileSync(file, filtered.join("\n") + "\n");
' "$HOME/.config/pnpm/rc" "${CACHE_ROOT}/packages/pnpm" || log_warn "pnpm rc update skipped"
fi

backup_if_exists "$HOME/.bunfig.toml"
cat <<EOF > "$HOME/.bunfig.toml"
[install]
registry = "${LOCAL_PROXY_BASE}/repository/npm-group/"

[install.cache]
dir = "${CACHE_ROOT}/packages/bun"
EOF

# 5. pip & uv (3-tier: local-proxy -> nexus.megabyte.space -> pypi.org)
mkdir -p "$HOME/.config/pip" "$HOME/.config/uv"
backup_if_exists "$HOME/.config/pip/pip.conf"
cat <<EOF > "$HOME/.config/pip/pip.conf"
[global]
index-url = ${LOCAL_PROXY_BASE}/repository/pypi-group/simple/
cache-dir = ${CACHE_ROOT}/packages/pip
timeout = 20
EOF

backup_if_exists "$HOME/.config/uv/uv.toml"
cat <<EOF > "$HOME/.config/uv/uv.toml"
cache-dir = "${CACHE_ROOT}/packages/uv"
index-url = "${LOCAL_PROXY_BASE}/repository/pypi-group/simple"
allow-insecure-host = ["127.0.0.1:${LOCAL_PROXY_PORT}", "127.0.0.1"]
EOF

# 6. Cargo (Rust) — both ~/.cargo/config.toml and XDG ~/.local/share/cargo/config.toml so Cargo
#    resolves 127.0.0.1:4880 even when CARGO_HOME is unset in non-interactive shells.
for cargo_dir in "$HOME/.cargo" "$HOME/.local/share/cargo"; do
  mkdir -p "$cargo_dir"
  backup_if_exists "$cargo_dir/config.toml"
  cat <<EOF > "$cargo_dir/config.toml"
[source.crates-io]
replace-with = "megabyte-local"

[source.megabyte-local]
registry = "sparse+${LOCAL_PROXY_BASE}/repository/cargo-proxy/"

[net]
retry = 3
git-fetch-with-cli = true
EOF
done

# 7. Go uses the local adapter for default module routing.
if command -v go >/dev/null 2>&1; then
  go env -w GOPROXY="${LOCAL_PROXY_BASE}/repository/go-group/,https://proxy.golang.org,direct" || true
  go env -w GOMODCACHE="${CACHE_ROOT}/packages/gomod" || true
  go env -w GOCACHE="${CACHE_ROOT}/build/go-build" || true
fi

# 7a. RubyGems (~/.gemrc :sources: — 3-tier: local-proxy -> rubygems-group -> rubygems.org)
backup_if_exists "$HOME/.gemrc"
cat <<EOF > "$HOME/.gemrc"
---
:backtrace: false
:bulk_threshold: 1000
:sources:
- ${LOCAL_PROXY_BASE}/repository/rubygems-group/
:update_sources: true
:verbose: true
gem: --no-document
EOF

# 7b. R / CRAN (~/.Rprofile repos — Nexus r-group with CRAN cloud fallback)
backup_if_exists "$HOME/.Rprofile"
cat <<EOF > "$HOME/.Rprofile"
# Megabyte Nexus r-group (blends hosted + proxy), CRAN cloud fallback.
local({
  repos <- getOption("repos")
  repos["MEGABYTE"] <- "${NEXUS_BASE}/repository/r-group/"
  repos["CRAN"] <- "https://cloud.r-project.org/"
  options(repos = repos)
})
EOF

# 8. Maven & Gradle (both standard and XDG paths)
for m2_file in "$HOME/.m2/settings.xml" "$HOME/.config/maven/settings.xml"; do
  mkdir -p "$(dirname "$m2_file")"
  backup_if_exists "$m2_file"
  cat <<EOF > "$m2_file"
<settings xmlns="http://maven.apache.org/SETTINGS/1.0.0"
          xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
          xsi:schemaLocation="http://maven.apache.org/SETTINGS/1.0.0 https://maven.apache.org/xsd/settings-1.0.0.xsd">
  <localRepository>${CACHE_ROOT}/packages/m2</localRepository>
  <mirrors>
    <mirror>
      <id>megabyte-local-nexus</id>
      <name>Megabyte 3-Tier Local + Nexus Maven Public Group</name>
      <url>${LOCAL_PROXY_BASE}/repository/maven-public/</url>
      <mirrorOf>central</mirrorOf>
    </mirror>
  </mirrors>
</settings>
EOF
done

for gradle_file in "$HOME/.gradle/init.gradle" "$HOME/.local/share/gradle/init.gradle" "${CACHE_ROOT}/packages/gradle/init.gradle"; do
  mkdir -p "$(dirname "$gradle_file")"
  backup_if_exists "$gradle_file"
  cat <<EOF > "$gradle_file"
allprojects {
    buildscript {
        repositories {
            maven { allowInsecureProtocol = true; url "${LOCAL_PROXY_BASE}/repository/maven-public/" }
            maven { url "${NEXUS_BASE}/repository/maven-public/" }
            mavenCentral()
        }
    }
    repositories {
        maven { allowInsecureProtocol = true; url "${LOCAL_PROXY_BASE}/repository/maven-public/" }
        maven { url "${NEXUS_BASE}/repository/maven-public/" }
        mavenCentral()
    }
}
EOF
done

# 9. Docker Registry Mirror (Linux /etc/docker/daemon.json & macOS ~/.docker/daemon.json + ~/.config/docker/daemon.json)
update_docker_json() {
  local target_file="$1"
  local use_sudo="${2:-false}"
  local node_script='
const fs = require("node:fs");
const path = require("node:path");
const [file, mirror] = process.argv.slice(1);
fs.mkdirSync(path.dirname(file), { recursive: true });
let data = {};
try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
const mirrors = Array.isArray(data["registry-mirrors"]) ? data["registry-mirrors"] : [];
if (!mirrors.includes(mirror)) mirrors.unshift(mirror);
data["registry-mirrors"] = mirrors;
fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
'
  if [[ "$use_sudo" == "true" ]]; then
    $SUDO "$NODE_BIN" -e "$node_script" "$target_file" "$REGISTRY_HOST" || true
  else
    "$NODE_BIN" -e "$node_script" "$target_file" "$REGISTRY_HOST" || true
  fi
}

if [[ "$(uname -s)" == "Darwin" ]]; then
  update_docker_json "$HOME/.docker/daemon.json" "false"
  update_docker_json "$HOME/.config/docker/daemon.json" "false"
elif [[ "$(uname -s)" == "Linux" ]]; then
  if [[ $EUID -eq 0 ]]; then SUDO=""; else SUDO="sudo -n"; fi
  if command -v apt-get >/dev/null 2>&1 && $SUDO true 2>/dev/null; then
    $SUDO tee /etc/apt/apt.conf.d/90megabyte-nexus-cache >/dev/null <<EOF || true
Acquire::Retries "3";
Acquire::http::Timeout "15";
Acquire::https::Timeout "15";
Acquire::Queue-Mode "host";
EOF
    # shellcheck disable=SC1091 # Standard runtime OS metadata, unavailable on non-Linux lint hosts.
    CODENAME="$(. /etc/os-release 2>/dev/null && echo "${VERSION_CODENAME:-}")"
    ARCH="$(dpkg --print-architecture 2>/dev/null || echo "")"
    if [[ "$CODENAME" == "resolute" && "$ARCH" == "amd64" ]]; then
      $SUDO tee /etc/apt/sources.list.d/00-megabyte-nexus-mirror.list >/dev/null <<EOF || true
deb [arch=amd64] ${LOCAL_PROXY_BASE}/repository/apt-ubuntu-proxy/ resolute main restricted universe multiverse
deb [arch=amd64] ${LOCAL_PROXY_BASE}/repository/apt-ubuntu-proxy/ resolute-updates main restricted universe multiverse
deb [arch=amd64] ${LOCAL_PROXY_BASE}/repository/apt-ubuntu-proxy/ resolute-backports main restricted universe multiverse
deb [arch=amd64] ${LOCAL_PROXY_BASE}/repository/apt-security-proxy/ resolute-security main restricted universe multiverse
EOF
    fi
  fi
  if command -v docker >/dev/null 2>&1 && [[ -d /etc/docker ]] && $SUDO true 2>/dev/null; then
    update_docker_json "/etc/docker/daemon.json" "true"
    $SUDO systemctl reload docker 2>/dev/null || true
  fi
fi

# 10. Cache Pruning & Watermark Maintenance Utility
cat <<'EOF' > "$HOME/.local/bin/megabyte-cache-prune"
#!/usr/bin/env bash
set -euo pipefail
CACHE_ROOT="${XDG_CACHE_HOME:-$HOME/.cache}/megabyte"
MAX_AGE_DAYS="${MEGABYTE_CACHE_MAX_AGE_DAYS:-30}"
if [[ -d "$CACHE_ROOT" ]]; then
  find "$CACHE_ROOT/agents" "$CACHE_ROOT/build" -type f -atime +"$MAX_AGE_DAYS" -delete 2>/dev/null || true
  find "$CACHE_ROOT/packages" "$CACHE_ROOT/local-proxy/blobs" -type f -atime +60 -delete 2>/dev/null || true
  find "$CACHE_ROOT/local-proxy/meta" -type f -mtime +7 -delete 2>/dev/null || true
fi
EOF
chmod +x "$HOME/.local/bin/megabyte-cache-prune"

log_info "Configured 3-tier pass-through proxy (local: $LOCAL_PROXY_BASE -> nexus: $NEXUS_BASE -> upstream) and cache ($CACHE_ROOT)."
