#!/usr/bin/env bash
# Local trusted controller workers only. Credentials never form part of the profile.
set +x
set -euo pipefail
umask 077
validWorker() {
  local uuid='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  [[ $1 =~ $uuid && $2 =~ $uuid && $3 =~ $uuid && $1 == "$4" && $2 == "$5" ]]
}
validProfile() {
  jq -es '
    length==1 and (.[0] |
      (keys-["provider","small_model","plugin","permission","mcp"]==[]) and
      ((has("permission")|not) or .permission=="deny") and
      (.mcp | type=="object" and all(.[]; .=={"enabled":false})) and
      (.small_model=="litellm/deepseek-flash" or .small_model=="litellm/hybrid-coder") and
      (.provider=={"litellm":{"models":{"paperclip/auto":{"name":"paperclip/auto"},"paperclip/normal":{"name":"paperclip/normal"}},
        "options":{"baseURL":"https://llm.megabyte.space/v1","apiKey":"{env:LITELLM_API_KEY}"}}}) and
      (.plugin|type=="array" and length==1 and (.[0]|test("^file:///home/ubuntu/(\\.local/share/paperclip/agent-skills/|\\.paperclip/fleet-recovery/agent-skills-)[a-f0-9]{40}/control-plane/paperclip-opencode-spend\\.mjs$"))))' "$1" >/dev/null 2>&1
}
resolveAndRun() {
  local broker=$1 client=$2 profile=$3
  shift 3
  unset LITELLM_API_KEY OPENAI_API_KEY ANTHROPIC_API_KEY OPENCODE_CONFIG OPENCODE_CONFIG_CONTENT
  OPENCODE_CONFIG_CONTENT=$(cat "$profile") || return 78
  LITELLM_API_KEY=$(timeout --kill-after=1 12 "$broker" LITELLM_API_KEY 2>/dev/null) || return 78
  [[ -n $LITELLM_API_KEY && $LITELLM_API_KEY != *[[:space:]]* ]] || return 78
  export LITELLM_API_KEY OPENCODE_CONFIG_CONTENT
  exec "$client" "$@"
}
protectedWorkerFile() {
  [[ ! -L $1 && -f $1 && $(realpath -e "$1") == "$1" && $(stat -c '%u:%a' "$1") == "1000:$2" ]]
}
launchLegionWorker() {
  local argument
  for argument in "$@"; do
    case "$argument" in
    --preflight) [[ $# == 1 ]] || return 64 ;;
    --preflight=*) return 64 ;;
    esac
  done
  [[ $HOME == /home/ubuntu && $EUID == 1000 && $(/usr/bin/hostname -s) == legion ]] || return 78
  local release agent company profile plugin sha api
  release=$(dirname "${BASH_SOURCE[0]}")
  agent=$(basename "$(dirname "$release")")
  company=$(basename "$(dirname "$(dirname "$release")")")
  [[ $release == "$HOME/.local/share/paperclip/local-opencode/$company/$agent/"* ]]
  [[ $(stat -c '%u:%a' "$release") == 1000:700 && $release == "$(realpath -e "$release")" ]]
  profile=$release/profile.json
  protectedWorkerFile "$release/launch" 700
  protectedWorkerFile "$profile" 600
  [[ ${BASH_SOURCE[0]} == "$release/launch" ]]
  sha=$(cat "$release/launch" "$profile" | sha256sum)
  [[ $release == "$HOME/.local/share/paperclip/local-opencode/$company/$agent/${sha%% *}" ]]
  validProfile "$profile"
  plugin=$(jq -er '.plugin[0]|ltrimstr("file://")' "$profile")
  [[ $(sha256sum "$plugin" | cut -d' ' -f1) == dfb08dd2edb3e09a98a5edaafbd3de1d0a3eab43ea9400ee0f3aba04b54746c3 ]]
  [[ -x $HOME/.local/bin/get-secret && -x $HOME/.local/bin/opencode ]]
  if [[ $# == 1 && $1 == --preflight ]]; then
    printf 'Verified Legion launcher and profile. No runtime credentials read.\n'
    return 0
  fi
  validWorker "$company" "$agent" "${PAPERCLIP_RUN_ID:-}" "${PAPERCLIP_COMPANY_ID:-}" "${PAPERCLIP_AGENT_ID:-}" || return 78
  api=${PAPERCLIP_API_URL:-}
  [[ $api == http://127.0.0.1:3100 || $api == http://127.0.0.1:3100/api ]] || return 78
  resolveAndRun "$HOME/.local/bin/get-secret" "$HOME/.local/bin/opencode" "$profile" "$@"
}
if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
  launchLegionWorker "$@"
fi
