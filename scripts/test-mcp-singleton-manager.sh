#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
fixture="$(mktemp -d "${TMPDIR:-/tmp}/mcp-singleton-manager.XXXXXX")"
trap 'rm -rf "$fixture"' EXIT

mkdir -p "$fixture/home/.local/bin" "$fixture/home/.agentskills/mcp-servers" \
  "$fixture/native-home/.local/bin" "$fixture/native-home/.agentskills/mcp-servers"
cp "$root/home/dot_local/bin/executable_mcp-singleton-broker.mjs" "$fixture/home/.local/bin/mcp-singleton-broker.mjs"
cp "$root/home/dot_local/bin/executable_mcp-singleton-broker.mjs" "$fixture/native-home/.local/bin/mcp-singleton-broker.mjs"
printf '# fixture\n' >"$fixture/home/.agentskills/mcp-servers/paperclip-mcp-stdio-runner.mjs"
printf '# fixture\n' >"$fixture/native-home/.agentskills/mcp-servers/paperclip-mcp-stdio-runner.mjs"

# Native platform detection must be executable without the test override.
HOME="$fixture/native-home" \
XDG_CONFIG_HOME="$fixture/native-home/.config" \
XDG_STATE_HOME="$fixture/native-home/.local/state" \
MCP_SINGLETON_RUNTIME_DIR="$fixture/native-runtime/mcp-singletons" \
MCP_SINGLETON_NODE="$(command -v node)" \
MCP_SINGLETON_SERVICES="cloudflare-mcp" \
bash "$root/home/dot_local/bin/executable_mcp-singleton-manager" render >/dev/null

HOME="$fixture/home" \
XDG_CONFIG_HOME="$fixture/home/.config" \
XDG_STATE_HOME="$fixture/home/.local/state" \
MCP_SINGLETON_PLATFORM=linux \
MCP_SINGLETON_RUNTIME_DIR="$fixture/runtime/mcp-singletons" \
MCP_SINGLETON_NODE="$(command -v node)" \
MCP_SINGLETON_SERVICES="cloudflare-mcp theme-tools-mcp" \
bash "$root/home/dot_local/bin/executable_mcp-singleton-manager" render >/dev/null

unit="$fixture/home/.config/systemd/user/mcp-singletons.service"
config="$fixture/home/.config/mcp-singletons/config.json"
test -f "$unit"
test -f "$config"
if [ "$(uname -s)" = Darwin ]; then
  mode=$(stat -f '%Lp' "$unit")
else
  mode=$(stat -c '%a' -- "$unit")
fi
test "$mode" = 600
grep -q '^ProtectSystem=strict$' "$unit"
grep -q '^StartLimitIntervalSec=60$' "$unit"
grep -q '^StartLimitBurst=5$' "$unit"
grep -q '^MemoryMax=512M$' "$unit"
grep -q '^TasksMax=128$' "$unit"
grep -q '^CPUQuota=200%$' "$unit"
grep -q '^NoNewPrivileges=true$' "$unit"
grep -q '^RuntimeDirectory=mcp-singletons$' "$unit"
grep -q '^RuntimeDirectoryMode=0700$' "$unit"
grep -q 'systemctl --user restart "$systemd_unit_name"' "$root/home/dot_local/bin/executable_mcp-singleton-manager"
node -e 'const c=require(process.argv[1]); const ids=Object.keys(c.services); if (ids.join(",") !== "cloudflare-mcp,theme-tools-mcp" || c.hostContract.platform !== "linux" || c.hostContract.lingerPolicy !== "forbid" || !c.runtimeDir.endsWith("/runtime/mcp-singletons")) process.exit(1)' "$config"

if HOME="$fixture/home" MCP_SINGLETON_PLATFORM=linux MCP_SINGLETON_LINGER_POLICY=invalid \
  bash "$root/home/dot_local/bin/executable_mcp-singleton-manager" render >/dev/null 2>&1; then
  printf 'invalid linger policy unexpectedly accepted\n' >&2
  exit 1
fi

printf 'mcp singleton manager linux render: ok\n'
