#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WRAPPER="$ROOT/home/dot_local/bin/executable_syncoid-ssh-wrapper"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/bin"
cat >"$TMP/bin/zfs" <<'SH'
#!/bin/sh
printf '%s\n' "$@"
SH
chmod +x "$TMP/bin/zfs"

PATH="$TMP/bin:$PATH" SSH_ORIGINAL_COMMAND='zfs list -H -o name rpool/data' "$WRAPPER" rpool/data >"$TMP/allowed"
grep -Fxq 'list' "$TMP/allowed"
grep -Fxq 'rpool/data' "$TMP/allowed"

cat >"$TMP/bin/zstd" <<'SH'
#!/bin/sh
test "$1" = -3
cat
SH
chmod +x "$TMP/bin/zstd"
PATH="$TMP/bin:$PATH" SSH_ORIGINAL_COMMAND='zfs send -i rpool/data@base rpool/data@fixture | zstd -3' "$WRAPPER" rpool/data >"$TMP/stream"
grep -Fxq 'rpool/data@fixture' "$TMP/stream"

reject() {
  if PATH="$TMP/bin:$PATH" SSH_ORIGINAL_COMMAND="$1" "$WRAPPER" rpool/data >/dev/null 2>&1; then
    printf 'accepted unsafe command: %s\n' "$1" >&2
    exit 1
  fi
}

for handshake in "exit" "echo -n"; do
  SSH_ORIGINAL_COMMAND="$handshake" "$WRAPPER" rpool/data >"$TMP/handshake"
  test ! -s "$TMP/handshake"
done

reject 'echo -n extra'
reject 'exit 1'
reject 'zfs list; id'
reject 'zfs list && id'
reject 'zfs list $(id)'
reject 'zfs list > /tmp/leak'
reject 'zfs destroy rpool/data'
reject 'zfs send rpool/data@snap --output=/tmp/leak'
reject '/bin/sh -c id'
reject 'zpool status; id'
reject 'zfs list -H -o name rpool/other'
reject 'zfs list -H -o name rpool rpool/data'
reject 'zfs send -R rpool/data@fixture'
reject 'zfs send rpool/data2@fixture'
reject 'zfs send -t opaque-fixture'
reject 'zfs send rpool/data@fixture | zstd unexpected-operand'
reject 'zfs send rpool/data@fixture | mbuffer -q -s 128k -m 2048M'
if PATH="$TMP/bin:$PATH" SSH_ORIGINAL_COMMAND='zfs list rpool/data' "$WRAPPER" >/dev/null 2>&1; then
  exit 1
fi

cat >"$TMP/bin/zstream" <<'SH'
#!/bin/sh
test "$1" = token || exit 2
printf "toname: 'rpool/data@target'\ntoguid: 202\nfromguid: 101\n"
SH
cat >"$TMP/bin/zfs" <<'SH'
#!/bin/sh
case "$1" in
  get) printf 'guid\t202\ncreatetxg\t%s\n' "$(cat "${0%/*}/target-txg")" ;;
  list) printf 'rpool/data#base\t101\t40\n' ;;
  send) printf 'fixture stream\n' ;;
  *) exit 2 ;;
esac
SH
chmod +x "$TMP/bin/zstream"

printf '41\n' >"$TMP/bin/target-txg"
PATH="$TMP/bin:$PATH" SSH_ORIGINAL_COMMAND='zfs send -t 1-a-b-c' "$WRAPPER" rpool/data >"$TMP/resumed"
grep -Fxq 'fixture stream' "$TMP/resumed"
for target_txg in 39 40; do
  printf '%s\n' "$target_txg" >"$TMP/bin/target-txg"
  reject 'zfs send -t 1-a-b-c'
done

echo 'syncoid-ssh-wrapper: PASS'
