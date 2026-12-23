#!/usr/bin/env bash
# Load only the pure calendar function from the reviewed local script.
set -euo pipefail
export LC_ALL=C
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
sed -n '/^utc_day() {$/,/^}$/p' "$ROOT/scripts/sign-bootstrap-renewal.sh" >"$TMP/day"
# shellcheck source=/dev/null
source "$TMP/day"
cd "$TMP"
# GNU -r interprets its argument as a reference file. It must never win.
touch 1709164800
for epoch in 0 946684800 1709164800 1735689599 1735689600 2147483648; do
  expected="$(node -p 'new Date(Number(process.argv[1]) * 1000).toISOString().slice(0, 10).replaceAll("-", "")' "$epoch")"
  [[ "$(utc_day "$epoch")" == "$expected" ]]
  printf 'PASS epoch %s\n' "$epoch"
done
# Simulate each CLI on the same kernel and stop on unsupported or bad output.
date() {
  case "$MODE:$*" in
    'bsd:-u -r 0 +%Y%m%d' | 'gnu:-u -d @0 +%Y%m%d' | 'broken:-u -d @0 +%Y%m%d' | 'malformed:-u -d @0 +%Y%m%d') printf '19700101\n' ;;
    'bsd:-u -r 86400 +%Y%m%d' | 'gnu:-u -d @86400 +%Y%m%d') printf '19700102\n' ;;
    'broken:-u -r 86400 +%Y%m%d') printf '20200101\n' ;;
    'malformed:-u -d @86400 +%Y%m%d') printf 'invalid\n' ;;
    *) return 1 ;;
  esac
}
for MODE in bsd gnu; do
  [[ "$(utc_day 86400)" == 19700102 ]]
  printf 'PASS %s\n' "$MODE"
done
for MODE in broken malformed unsupported; do
  if utc_day 86400 >result; then exit 1; fi
  [[ ! -s result ]]
  printf 'PASS rejected %s\n' "$MODE"
done
