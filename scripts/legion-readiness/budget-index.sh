#!/usr/bin/env bash
# One-shot only. Never trigger a restore, restart or accounting mutation.
set -euo pipefail
if [[ $# == 2 && $1 == recover && $2 =~ ^[1-9][0-9]{0,9}$ ]]; then
  expected_oid=$2
elif [[ $# == 1 && $1 =~ ^(check|apply|rollback)$ ]]; then
  expected_oid=0
else
  exit 64
fi
[[ $(hostname -s) == legion && $EUID == 1000 && $HOME == /home/ubuntu ]]
dir=$(cd "$(dirname "$0")" && pwd -P)
service="$HOME/.paperclip/cli/current/node_modules/@paperclipai/server/dist/services/budget-exposure.js"
[[ $(sha256sum "$service" | cut -c1-64) == 35e9552481c9842d107c951c38c28e6f5d0994971d45f08fea07ac39ea621d1e ]]
db=paperclip-legion-db
[[ $(docker inspect "$db" --format '{{.Image}}') == sha256:3645570cccdfa447589da9f57dd740faa29b30938e861289a5574b6ca6b03826 ]]
[[ $(docker inspect "$db" --format '{{.State.Running}}') == true ]]
if [[ $1 != check ]]; then
  [[ $(zpool list -H -o health rpool) == ONLINE ]]
  busy=$(docker exec "$db" psql -XqAt -U postgres -d paperclip -v ON_ERROR_STOP=1 -c "
    SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database()
      AND (state='idle in transaction' OR now()-xact_start>interval '90 seconds'
        OR cardinality(pg_blocking_pids(pid))>0 OR application_name IN ('pg_dump','pg_restore')))
      OR EXISTS(SELECT 1 FROM pg_stat_progress_create_index)
      OR EXISTS(SELECT 1 FROM pg_stat_progress_basebackup);")
  [[ $busy == f ]] || {
    printf 'Writer, backup or wait detected. Defer maintenance.\n' >&2
    exit 75
  }
fi
docker exec -i "$db" psql -qAtX -U postgres -d paperclip -v ON_ERROR_STOP=1 -v "mode=$1" -v "expected_oid=$expected_oid" <"$dir/budget-index.sql"
