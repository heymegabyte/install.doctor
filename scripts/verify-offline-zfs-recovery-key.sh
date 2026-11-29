#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
umask 077

root_pattern='^[A-Za-z][A-Za-z0-9_.:-]*(/[A-Za-z0-9_.:-]+)+$'
if (( $# != 4 && $# != 5 )) ||
   [[ ! "$1" =~ $root_pattern ||
      ! "$2" =~ ^[A-Za-z][A-Za-z0-9_.:-]*(/[A-Za-z0-9_.:-]+)+@[A-Za-z0-9_.:-]+$ ||
      ! "$3" =~ ^[0-9]{1,20}$ ||
      ! "$4" =~ ^[A-Za-z0-9_.:-]{1,128}$ ||
      ! "${5-$1}" =~ $root_pattern ]]; then
  printf 'Usage: %s <received encryption root> <received snapshot> <snapshot GUID> <key generation> [<original catalog root>] < catalog.json\n' "$0" >&2
  exit 2
fi
root=$1 snapshot=$2 guid=$3 generation=$4
dataset=${snapshot%@*}
catalog_root=${5-$root}

fail() {
  printf 'Offline ZFS recovery key verification failed.\n' >&2
  exit 1
}

[[ "$dataset" == "$root" || "$dataset" == "$root/"* ]] || fail
catalog_snapshot="$catalog_root${snapshot#"$root"}"

[[ "$(zfs get -H -o value encryptionroot "$dataset" 2>/dev/null)" == "$root" &&
   "$(zfs get -H -o value keyformat "$root" 2>/dev/null)" == raw &&
   "$(zfs get -Hp -o value guid "$snapshot" 2>/dev/null)" == "$guid" &&
   "$(findmnt -T /run -n -o FSTYPE)" == tmpfs ]] || fail

scratch=$(mktemp -d /run/offline-zfs-key.XXXXXX)
trap 'if [[ -f "$scratch/key" ]]; then unlink "$scratch/key"; fi; rmdir "$scratch"' EXIT
if ! jq -ers --arg target "$catalog_root" --arg snapshot "$catalog_snapshot" --arg generation "$generation" '
  if length != 1 or .[0].version != 1 then error("Invalid catalog") else .[0] end
  | [.entries[] | select(.kind == "zfs-encryption-key" and
      .target == $target and .generation == $generation)]
  | if length != 1 or
       (.[0].backupGenerations | index($snapshot)) == null or
       .[0].encoding != "base64-raw-32" or
       (.[0].material | test("^[A-Za-z0-9+/]{43}=$") | not)
    then error("Invalid key entry") else .[0].material end
' 2>/dev/null | base64 -d > "$scratch/key" 2>/dev/null; then
  fail
fi
[[ "$(wc -c < "$scratch/key")" -eq 32 ]] || fail
timeout -k 2 12 zfs load-key -n -L "file://$scratch/key" "$root" >/dev/null 2>&1 || fail
printf 'Offline ZFS key matches the pinned encryption root and snapshot.\n'
