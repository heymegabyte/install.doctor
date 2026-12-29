#!/usr/bin/env bash
set -euo pipefail
umask 022

collector=/var/lib/node_exporter/textfile_collector
scratch=$(mktemp "$collector/.zpool-scrub.XXXXXX")
trap 'test ! -e "$scratch" || unlink "$scratch"' EXIT
{
  printf '%s\n' \
    '# HELP zpool_completed_scrub_timestamp_seconds End time of the latest completed scrub reported by OpenZFS.' \
    '# TYPE zpool_completed_scrub_timestamp_seconds gauge' \
    '# HELP zpool_completed_scrub_errors Errors reported by that completed scrub.' \
    '# TYPE zpool_completed_scrub_errors gauge'
  timeout -k 2 10 zpool status -j --json-int | jq -r '
    def uint: type == "number" and floor == . and . >= 0 and . <= 9007199254740991;
    if (.pools | type) != "object" then error("invalid ZFS pool inventory") else .pools end
    | to_entries[]
    | select(.key | test("^[A-Za-z][A-Za-z0-9_.:-]*$"))
    | .key as $pool
    | .value.scan_stats
    | select(type == "object" and .function == "SCRUB" and .state == "FINISHED")
    | select((.end_time | uint and . > 0) and (.errors | uint))
    | "zpool_completed_scrub_timestamp_seconds{pool=\"\($pool)\"} \(.end_time)",
      "zpool_completed_scrub_errors{pool=\"\($pool)\"} \(.errors)"'
} > "$scratch"
chmod 0644 "$scratch"
mv -T -- "$scratch" "$collector/zpool-completed-scrub.prom"
