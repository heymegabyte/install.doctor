#!/usr/bin/env bash
# Exercise the real assembler in a temporary tree using only synthetic trust data.
set -euo pipefail
umask 077
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
cd "$TMP"
SOURCE=packages/control-plane
ASSEMBLER=scripts/assemble-bootstrap-publisher.sh
TRUST="$SOURCE/src/release-trust.json"
mkdir -p scripts "$SOURCE/scripts" "$SOURCE/src" .release-work
cp "$ROOT/$ASSEMBLER" "$ASSEMBLER"
cp "$ROOT/$SOURCE"/package{,-lock}.json "$SOURCE/"
cp "$ROOT/$SOURCE"/scripts/{publish-release-to-r2,release-publication,desktop-release-publication,r2-publication-storage}.mjs "$SOURCE/scripts/"
cp "$ROOT/$SOURCE/src/release-policy.ts" "$SOURCE/src/"
cat >fixture <<'JSON'
{"schemaVersion":2,"products":{
  "legacy-install-doctor":{"origin":"https://app.install.doctor","signatureNamespace":"install.doctor.release","signers":{"unit":"ssh-ed25519 AAAA legacy"}},
  "desktop-tools":{"origin":"https://desktop.tools","signatureNamespace":"desktop.tools.release","signers":{"unit":"ssh-ed25519 BBBB desktop"}}
}}
JSON
export SIGNER_ID=unit
reject() {
  if bash "$ASSEMBLER" "$1" >result 2>&1; then
    printf 'FAIL accepted %s\n' "$2" >&2
    exit 1
  fi
  printf 'PASS rejected %s\n' "$2"
}
while IFS= read -r filter; do
  jq "$filter" fixture >"$TRUST"
  reject activation-tools "$filter"
  [[ ! -e activation-tools ]]
done <<'FILTERS'
.schemaVersion = 1
.products["legacy-install-doctor"].signers = {}
.products["legacy-install-doctor"].signers.unit = null
.products["legacy-install-doctor"].signers.unit = "ssh-ed25519 AAAA\nssh-ed25519 BBBB"
.products["legacy-install-doctor"].signers.unit = "ssh-ed25519 AAAA\n"
.products["legacy-install-doctor"].signers.unit = "unknown"
.products["legacy-install-doctor"].origin = "https://desktop.tools"
.products["legacy-install-doctor"].signatureNamespace = "desktop.tools.release"
.signers = .products["desktop-tools"].signers | del(.products)
FILTERS
cat fixture fixture >"$TRUST"
reject activation-tools 'multiple documents'
cp fixture "$TRUST"
reject elsewhere 'unapproved destination'
SIGNER_ID=absent reject renewal-tools 'missing signer'
for DEST in .release-work/publisher activation-tools renewal-tools; do
  bash "$ASSEMBLER" "$DEST"
  printf 'ssh-ed25519 AAAA legacy\n' | cmp - "$DEST/release-public-key"
  for file in package.json package-lock.json; do
    cmp "$SOURCE/$file" "$DEST/$file"
  done
  for file in "$SOURCE"/scripts/*.mjs "$SOURCE"/src/*.ts; do
    cmp "$file" "$DEST/${file#"$SOURCE"/}"
  done
  [[ "$(find "$DEST" -type f | wc -l)" -eq 8 ]]
  reject "$DEST" 'pre-existing directory'
  printf 'PASS assembled %s\n' "$DEST"
done
for file in scripts/desktop-release-publication.mjs src/release-policy.ts; do
  mv activation-tools completed
  mv "$SOURCE/$file" held
  reject activation-tools "missing $file"
  [[ ! -e activation-tools/release-public-key ]]
  mv held "$SOURCE/$file"
  mv activation-tools "incomplete-${file##*/}"
  mv completed activation-tools
done
