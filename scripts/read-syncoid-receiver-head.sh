#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C

fail() {
  printf 'Syncoid receiver evidence: %s\n' "$1" >&2
  exit 1
}

if (( $# != 4 )); then
  printf 'Usage: %s DATASET DATASET_GUID SNAPSHOT SNAPSHOT_GUID\n' "$0" >&2
  exit 2
fi
dataset=$1
dataset_guid=$2
snapshot=$3
snapshot_guid=$4

if [[ ! "$dataset" =~ ^[A-Za-z][A-Za-z0-9_.:-]*(/[A-Za-z0-9_.:-]+)+$ ||
      ! "$snapshot" =~ ^[A-Za-z0-9_.:-]+$ ||
      ! "$dataset_guid" =~ ^[1-9][0-9]{0,19}$ ||
      ! "$snapshot_guid" =~ ^[1-9][0-9]{0,19}$ ]]; then
  fail 'Expected an exact receiver dataset, snapshot, and numeric ZFS GUIDs.'
fi

read_head() {
  zfs get -H -p -o value "guid,mounted,readonly,written@$snapshot" "$dataset"
}

anchor=$(zfs get -H -p -o value guid "$dataset@$snapshot") || fail "Cannot read snapshot GUID."
[[ "$anchor" == "$snapshot_guid" ]] || fail "Snapshot GUID differs from the requested anchor."
first=$(read_head) || fail "Cannot read receiver head."
second=$(read_head) || fail "Cannot recheck receiver head."
anchor_recheck=$(zfs get -H -p -o value guid "$dataset@$snapshot") || fail "Cannot recheck snapshot GUID."
[[ "$first" == "$second" && "$anchor_recheck" == "$anchor" ]] || fail "Receiver changed during observation."

mapfile -t fields <<< "$first"
if [[ "${#fields[@]}" != 4 || "${fields[0]}" != "$dataset_guid" ||
      "${fields[1]}" != no || "${fields[2]}" != on ]]; then
  fail 'Receiver identity or unmounted read-only state does not match.'
fi
written=${fields[3]}
if [[ ! "$written" =~ ^(0|[1-9][0-9]{0,15})$ ]] || (( written > 9007199254740991 )); then
  fail 'Receiver returned an invalid or unsupported byte count.'
fi

printf '{"snapshotGuid":"%s","writtenBytes":%s}\n' "$snapshot_guid" "$written"
