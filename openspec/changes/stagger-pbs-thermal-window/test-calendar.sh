#!/usr/bin/env bash
set -euo pipefail
SOURCE=home/dot_local/bin/post-installx/executable_post-workstation.sh
# Exercise only calendar arithmetic, without running the host installer.
CALENDAR="$(sed -n '/^  PBS_OFFSET_MIN=/,/^  PBS_CAL=/p' "$SOURCE")"
checkCalendar() {
  local HOST_SHORT="$1" HOST_HASH="$2" EXPECTED="$3" PBS_CAL
  eval "$CALENDAR"
  if [[ "$PBS_CAL" != "*-*-* $EXPECTED:00" ]]; then
    printf 'Unexpected schedule for %s with hash %s %s\n' "$HOST_SHORT" "$HOST_HASH" "$PBS_CAL" >&2
    return 1
  fi
}
checkCalendar omen 15 00:05
checkCalendar legion 30 00:30
checkCalendar zen 0 01:45
checkCalendar other 89 03:14
