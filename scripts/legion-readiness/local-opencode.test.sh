#!/usr/bin/env bash
# Isolated behavior tests. No controller, credential or network is used.
set -euo pipefail
umask 077
dir=$(cd "$(dirname "$0")" && pwd -P)
# shellcheck source=scripts/legion-readiness/local-opencode.sh
source "$dir/local-opencode.sh"
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
uuid1=00000000-0000-0000-0000-000000000001
uuid2=00000000-0000-0000-0000-000000000002
run=00000000-0000-0000-0000-000000000003
assertReject() {
  if "$@"; then
    printf 'Unexpected success at %s\n' "$1" >&2
    exit 1
  fi
}
validWorker "$uuid1" "$uuid2" "$run" "$uuid1" "$uuid2"
assertReject validWorker "$uuid1" "$uuid2" "" "$uuid1" "$uuid2"
assertReject validWorker "$uuid1" "$uuid2" "$run" "$uuid2" "$uuid1"
assertReject validWorker "$uuid1" "$uuid2" / "$uuid1" "$uuid2"
assertReject validWorker "$uuid1" "$uuid2" "$run" "$uuid1" "$uuid1"
assertReject validWorker "$uuid1" "$uuid2" "$run" "$uuid2" "$uuid2"
cat >"$scratch/profile.json" <<'JSON'
{"plugin":["file:///home/ubuntu/.local/share/paperclip/agent-skills/779dabe0d25f32dcf5d321a6039b020cdf2aa60b/control-plane/paperclip-opencode-spend.mjs"],"permission":"deny","mcp":{"unrelated":{"enabled":false}},"small_model":"litellm/deepseek-flash","provider":{"litellm":{"models":{"paperclip/auto":{"name":"paperclip/auto"},"paperclip/normal":{"name":"paperclip/normal"}},"options":{"baseURL":"https://llm.megabyte.space/v1","apiKey":"{env:LITELLM_API_KEY}"}}}}
JSON
validProfile "$scratch/profile.json"
for change in '.mcp.unrelated.enabled=true' '.permission="allow"' '.plugin=[]' '.provider.litellm.options.baseURL="https://example.invalid"' '.provider.litellm.options.apiKey="bad"' '.provider.litellm.options.extra="unexpected"' '.extra=1' '.small_model="invalid"' '.provider.litellm.models={}' '.plugin[0]="file:///tmp/plugin.mjs"'; do
  jq "$change" "$scratch/profile.json" >"$scratch/altered"
  assertReject validProfile "$scratch/altered"
done
cat >"$scratch/broker" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
[[ $1 == LITELLM_API_KEY && -z ${LITELLM_API_KEY+x} && $# == 1 ]]
case $RESULT in
  success) printf '%s' "$NON_SECRET_TEST_VALUE";;
  empty) exit 0 ;;
  multiline) printf 'one\ntwo';;
  denied) printf 'unavailable' >&2;exit 2 ;;
esac
SH
cat >"$scratch/app" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
[[ $LITELLM_API_KEY == "$NON_SECRET_TEST_VALUE" && $OPENCODE_CONFIG_CONTENT == "$(cat "$PROFILE")" ]]
[[ -z ${OPENAI_API_KEY+x} && -z ${ANTHROPIC_API_KEY+x} && -z ${OPENCODE_CONFIG+x} ]]
[[ $# == 3 && $1 == run && $2 == 'two words' && $3 == '--empty' ]]
exit 17
SH
chmod 700 "$scratch/app" "$scratch/broker"
export NON_SECRET_TEST_VALUE="sample-$RANDOM" PROFILE="$scratch/profile.json" RESULT
export LITELLM_API_KEY=ignored OPENAI_API_KEY=ignored ANTHROPIC_API_KEY=ignored OPENCODE_CONFIG=ignored
for RESULT in empty multiline denied success; do
  code=0
  (
    set -e
    resolveAndRun "$scratch/broker" "$scratch/app" "$PROFILE" run "two words" --empty
  ) >"$scratch/output" 2>&1 || code=$?
  [[ ! -s $scratch/output ]]
  if [[ $RESULT == success ]]; then [[ $code == 17 ]]; else [[ $code == 78 ]]; fi
done
printf 'Worker identity, protected profile, resolver and launch checks passed.\n'

# A malformed check must stop before host access, the broker or client.
for args in '--preflight run' 'models --preflight' '--preflight --preflight' '--preflight=1'; do
  read -r -a tokens <<<"$args"
  code=0
  bash "$dir/local-opencode.sh" "${tokens[@]}" >"$scratch/check.out" 2>&1 || code=$?
  [[ $code == 64 && ! -s $scratch/check.out ]]
done
printf 'Rejected malformed preflight requests before host access.\n'
