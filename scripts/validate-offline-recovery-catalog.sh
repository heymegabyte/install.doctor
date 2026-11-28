#!/usr/bin/env bash
set -euo pipefail

if (( $# != 0 )); then
  printf 'Usage: validate-offline-recovery-catalog.sh < catalog.json\n' >&2
  exit 2
fi

# Redirect parser diagnostics so malformed input cannot disclose catalog material.
if ! jq -es '
  def nonempty: type == "string" and length > 0;
  def entry:
    type == "object" and
    ((keys - ["backupGenerations","encoding","fingerprint","generation","kind","material","target"]) | length == 0) and
    all(.kind, .target, .generation, .encoding, .material; nonempty) and
    (if has("fingerprint") then (.fingerprint | nonempty) else true end) and
    (.backupGenerations |
      type == "array" and length > 0 and all(.[]; nonempty) and (length == (unique | length)));
  length == 1 and (.[0] |
    type == "object" and keys == ["entries","version"] and
    .version == 1 and
    (.entries | type == "array" and length > 0 and all(.[]; entry) and
      (length == (unique_by([.kind,.target,.generation]) | length))))
' >/dev/null 2>&1; then
  printf 'Offline recovery catalog failed version, entry, or uniqueness validation.\n' >&2
  exit 1
fi
