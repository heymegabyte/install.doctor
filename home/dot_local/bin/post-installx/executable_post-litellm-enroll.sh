#!/usr/bin/env bash
# Verify the existing managed Ollama origin before controller enrollment.
set -euo pipefail

if [[ "${INSTALL_DOCTOR_LITELLM_ENROLL:-0}" != "1" ]]; then
  printf '%s\n' 'Skipping LiteLLM origin verification. Enable it for an enrolled Ollama host.'
  exit 0
fi

if ! command -v ollama >/dev/null 2>&1; then
  printf '%s\n' 'LiteLLM origin verification is inapplicable without Ollama.'
  exit 0
fi

fail() {
  printf 'LiteLLM origin verification failed: %s\n' "$1" >&2
  exit 1
}

token_file=${OLLAMA_GATEWAY_TOKEN_FILE:-"$HOME/.config/megabyte/ollama-gateway.token"}
[[ -f "$token_file" && -r "$token_file" && -s "$token_file" ]] ||
  fail 'the enrolled origin credential is unavailable'
token=$(<"$token_file")
[[ -n "$token" && ! "$token" =~ [[:space:][:cntrl:]] ]] ||
  fail 'the enrolled origin credential is invalid'
command -v jq >/dev/null 2>&1 || fail 'jq is required'

if ! printf 'Authorization: Bearer %s\n' "$token" |
  curl --disable --noproxy '*' --silent --fail --max-time 5 --max-filesize 8192 --header @- \
    http://127.0.0.1:11435/admissionz |
  jq -es 'length == 1 and (.[0] | .available == true and .draining == false)' >/dev/null 2>&1; then
  fail 'the managed admission proxy is unavailable, unauthorized, or draining'
fi

printf '%s\n' 'Managed Ollama origin is ready. Fleet registration is owned by the authorized controller.'
