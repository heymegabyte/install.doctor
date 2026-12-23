#!/usr/bin/env bash
# Rehearse the two preflight checks without running the signers or touching the checkout.
set -euo pipefail
umask 077
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
cd "$TMP"
mkdir -p .github/workflows scripts packages/control-plane/{scripts,src} config/infisical
cp "$ROOT"/.github/workflows/bootstrap-release-{production,renew,activate,continuity}.yml .github/workflows/
cp "$ROOT"/scripts/{test-bootstrap-release-workflow.sh,infisical-identity-policy.mjs,sign-bootstrap-release.sh,sign-bootstrap-renewal.sh} scripts/
cp "$ROOT"/packages/control-plane/scripts/publish-release-to-r2.mjs packages/control-plane/scripts/
cp "$ROOT"/packages/control-plane/src/{env.ts,release-trust.json,release-keyring.ts} packages/control-plane/src/
cp "$ROOT"/config/infisical/bootstrap-release-identities.json config/infisical/
checkClean() {
  bash scripts/test-bootstrap-release-workflow.sh >result 2>&1 || {
    grep '^FAIL' result >&2
    exit 1
  }
  grep -q '^PASS release signer matches' result
  grep -q '^PASS renewal signer matches' result
}
rejectDrift() {
  if bash scripts/test-bootstrap-release-workflow.sh >result 2>&1; then
    printf 'Unexpected pass for %s %s\n' "$1" "$2" >&2
    exit 1
  fi
  grep -Fxq "FAIL $1 signer matches the reviewed script" result
  printf 'PASS rejected %s %s\n' "$1" "$2"
}
checkClean
for KIND in release renewal; do
  SCRIPT="scripts/sign-bootstrap-$KIND.sh"
  FLOW=".github/workflows/bootstrap-release-production.yml"
  KEY=SIGNER_SCRIPT_SHA256
  if [[ "$KIND" == renewal ]]; then
    FLOW=".github/workflows/bootstrap-release-renew.yml"
    KEY=RENEWAL_SIGNER_SCRIPT_SHA256
  fi
  printf '\n' >>"$SCRIPT"
  rejectDrift "$KIND" edit
  cp "$ROOT/$SCRIPT" "$SCRIPT"
  awk -v key="$KEY:" '$1 != key' "$ROOT/$FLOW" >"$FLOW"
  rejectDrift "$KIND" missing
  awk -v key="$KEY:" '{print; if ($1 == key) print}' "$ROOT/$FLOW" >"$FLOW"
  rejectDrift "$KIND" duplicate
  awk -v key="$KEY:" '{if ($1 == key) print "  " key " 0000000000000000000000000000000000000000000000000000000000000000"; else print}' "$ROOT/$FLOW" >"$FLOW"
  rejectDrift "$KIND" stale
  cp "$ROOT/$FLOW" "$FLOW"
  printf '  unexpected:\n    env: {"%s": "stale"}\n' "$KEY" >>"$FLOW"
  rejectDrift "$KIND" override
  cp "$ROOT/$FLOW" "$FLOW"
  checkClean
done
printf 'PASS both original signer checks recovered\n'
