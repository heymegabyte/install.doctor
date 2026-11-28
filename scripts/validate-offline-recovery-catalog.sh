#!/usr/bin/env bash
set -euo pipefail

if (( $# == 2 )) && [[ "$1" == --require-coverage ]]; then
  set -- --slurpfile requirements "$2"
elif (( $# != 0 )); then
  printf 'Usage: validate-offline-recovery-catalog.sh [--require-coverage requirements.json] < catalog.json\n' >&2
  exit 2
fi

# Redirect parser diagnostics so malformed input cannot disclose catalog material.
if ! jq -es "$@" '
  def nonempty: type == "string" and length > 0;
  def entry:
    type == "object" and
    ((keys - ["backupGenerations","encoding","fingerprint","generation","kind","material","target"]) | length == 0) and
    all(.kind, .target, .generation, .encoding, .material; nonempty) and
    (if has("fingerprint") then (.fingerprint | nonempty) else true end) and
    (.backupGenerations |
      type == "array" and length > 0 and all(.[]; nonempty) and (length == (unique | length)));
  def catalog:
    type == "object" and keys == ["entries","version"] and
    .version == 1 and
    (.entries | type == "array" and length > 0 and all(.[]; entry) and
      (length == (unique_by([.kind,.target,.generation]) | length)));
  def requirement:
    type == "object" and keys == ["backupGeneration","generation","kind","target"] and
    all(.kind, .target, .generation, .backupGeneration; nonempty);
  def covered($entries):
    type == "array" and length == 1 and (.[0] |
      type == "object" and keys == ["required","version"] and .version == 1 and
      (.required | type == "array" and length > 0 and all(.[]; requirement) and
        (length == (unique | length)) and
        all(.[]; . as $need |
          any($entries[];
            .kind == $need.kind and .target == $need.target and .generation == $need.generation and
            (.backupGenerations | index($need.backupGeneration) != null)))));
  length == 1 and (.[0] | catalog) and
    (if ($ARGS.named | has("requirements")) then
       .[0].entries as $entries | $ARGS.named.requirements | covered($entries)
     else true end)
' >/dev/null 2>&1; then
  printf 'Offline recovery catalog failed structure or required coverage validation.\n' >&2
  exit 1
fi
