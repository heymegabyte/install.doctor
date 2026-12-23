#!/usr/bin/env bash
# Stage only reviewed public inputs. No signing, package installation or object access.
set -euo pipefail
umask 077
cd "$(dirname "${BASH_SOURCE[0]}")/.."
[[ $# == 1 && ${SIGNER_ID:-} =~ ^[a-z0-9][a-z0-9._-]{0,127}$ ]] || exit 64
DEST="$1"
case "$DEST" in
  .release-work/publisher) [[ -d .release-work && ! -L .release-work ]] || exit 64 ;;
  renewal-tools | activation-tools) ;;
  *) exit 64 ;;
esac

SOURCE=packages/control-plane
# The legacy and desktop registries can contain the same signer ID.
KEY="$(jq -ser --arg id "$SIGNER_ID" '
  select(length == 1) | .[0] | select(.schemaVersion == 2)
  | .products["legacy-install-doctor"]
  | select(.origin == "https://app.install.doctor" and .signatureNamespace == "install.doctor.release")
  | .signers[$id] | select(type == "string")
  | select(test("\\Assh-ed25519 [A-Za-z0-9+/]+={0,3}( [^[:cntrl:]]{1,128})?\\z"))
' "$SOURCE/src/release-trust.json")"
# Require a fresh directory so no stale module can satisfy the import check.
mkdir "$DEST"
mkdir "$DEST/scripts" "$DEST/src"
cp "$SOURCE"/package{,-lock}.json "$DEST/"
cp "$SOURCE"/scripts/{publish-release-to-r2,release-publication,desktop-release-publication,r2-publication-storage}.mjs "$DEST/scripts/"
cp "$SOURCE/src/release-policy.ts" "$DEST/src/"
printf '%s\n' "$KEY" >"$DEST/release-public-key"
chmod 0600 "$DEST/release-public-key"
