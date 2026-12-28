#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=scripts/legion-readiness/controller-launch.sh
source ./controller-launch.sh
rejectCheck() {
  if "$@"; then
    printf 'Unexpected success in %s\n' "$1" >&2
    exit 1
  fi
}
validControllerAccount legion ubuntu 1000
rejectCheck validControllerAccount legion user 1000
rejectCheck validControllerAccount legion ubuntu-extra 1000
rejectCheck validControllerAccount legion ubuntu 0
rejectCheck validControllerAccount legion ubuntu 1001
rejectCheck validControllerAccount omen ubuntu 1000
validControllerFile '0:0:644' "$PACKAGE_FILE"
rejectCheck validControllerFile '1000:1000:644' "$PACKAGE_FILE"
rejectCheck validControllerFile '0:0:666' "$PACKAGE_FILE"
rejectCheck validControllerFile '0:0:644' /tmp/other.conf
tmp=$(mktemp -d)
trap 'rm -f "$tmp/dns"; rmdir "$tmp"' EXIT
writeControllerResolver >"$tmp/dns"
checkControllerResolver "$tmp/dns"
printf 'nameserver 192.0.2.1\n' >>"$tmp/dns"
rejectCheck checkControllerResolver "$tmp/dns"
: >"$tmp/dns"
rejectCheck checkControllerResolver "$tmp/dns"
rejectCheck checkControllerResolver "$tmp/missing"
rc=0
./controller-launch.sh --bad-option || rc=$?
[[ $rc == 64 ]]
rc=0
./controller-launch.sh --run --extra || rc=$?
[[ $rc == 64 ]]
printf 'Controller input tests passed\n'
