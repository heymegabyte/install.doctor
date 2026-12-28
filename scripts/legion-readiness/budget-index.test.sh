#!/usr/bin/env bash
# Synthetic PostgreSQL only. This image is already present on Legion.
set -euo pipefail
umask 077
dir=$(cd "$(dirname "$0")" && pwd -P)
image=sha256:3645570cccdfa447589da9f57dd740faa29b30938e861289a5574b6ca6b03826
[[ $(docker image inspect "$image" --format '{{.Id}}') == "$image" ]]
test -f "$dir/budget-index.sql"
# shellcheck disable=SC2016
tar -C "$dir" -cf - budget-index.sql | timeout --kill-after=5 180 docker run --rm -i --pull never \
  --network none --read-only --cap-drop ALL --security-opt no-new-privileges=true --user 999:999 \
  --cpus 1 --memory 1600m --pids-limit 80 --label org.heymegabyte.job=legion-index-qualification \
  --tmpfs /tmp:rw,nodev,nosuid,noexec,mode=1777,size=128m \
  --tmpfs /var/lib/postgresql/data:rw,nodev,nosuid,noexec,mode=0700,uid=999,gid=999,size=1000m \
  --entrypoint /bin/bash "$image" -euc '
  set -o pipefail
  cd /tmp
  tar -xf -
  export PGHOST=/tmp PGUSER=postgres PGDATA=/var/lib/postgresql/data
  initdb --auth-local=peer --auth-host=reject --username=postgres --data-checksums >/tmp/init.log
  pg_ctl -D "$PGDATA" -o "-c listen_addresses= -c unix_socket_directories=/tmp -c shared_buffers=32MB -c jit=off" -l /tmp/log -w start >/dev/null
  createdb paperclip
  sql(){ psql -XqAt -d paperclip -v ON_ERROR_STOP=1 "$@"; }
  control(){ sql -v "mode=$1" -f /tmp/budget-index.sql; }
  mustFail(){ if "$@" >/dev/null 2>&1;then printf "Expected a refusal\\n"; exit 1;fi; }
  mustFail control apply
  mustFail psql -XqAt -d postgres -v ON_ERROR_STOP=1 -v mode=apply -f /tmp/budget-index.sql
  sql <<\SQL
  CREATE TABLE heartbeat_runs(id int primary key, company_id uuid NOT NULL, agent_id uuid NOT NULL,
    cost_accounting_pending boolean, usage_json jsonb, updated_at int);
  CREATE INDEX heartbeat_runs_cost_accounting_pending_idx ON heartbeat_runs(updated_at,id) WHERE cost_accounting_pending=true;
  CREATE INDEX heartbeat_runs_company ON heartbeat_runs(company_id);
  INSERT INTO heartbeat_runs SELECT i,md5((i%41=0)::text)::uuid,md5((i%53)::text)::uuid,i%47=0,
    CASE WHEN i%67=0 THEN NULL ELSE jsonb_build_object($$data$$,data,$$accountingLateReceiptPending$$,i%1699=0,
    $$ledgerScope$$,jsonb_build_object($$projectId$$,i%7)) END,i FROM generate_series(1,22100) i
    CROSS JOIN LATERAL (SELECT string_agg(md5((i*351+j)::text),$$$$) AS data FROM generate_series(1,118) j) d;
  VACUUM ANALYZE heartbeat_runs;
  CREATE VIEW unsettled AS SELECT id,company_id,agent_id FROM heartbeat_runs WHERE
   cost_accounting_pending OR COALESCE(usage_json->>$$accountingLateReceiptPending$$,$$false$$)=$$true$$;
  CREATE TABLE baseline AS TABLE unsettled;
  EXPLAIN (ANALYZE, TIMING OFF) SELECT count(*) FROM unsettled WHERE company_id=md5($$false$$)::uuid;
SQL
  mustFail control unknown
  control check
  repair(){ sql -v mode=recover -v "expected_oid=$1" -f /tmp/budget-index.sql; }
  mustFail repair 1
  # A snapshot predating the concurrent index build blocks its final validation.
  PGAPPNAME=hold_for_fixture sql -c "BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT count(*) FROM heartbeat_runs; SELECT pg_sleep(5); ROLLBACK;" >/dev/null &
  reader=$!
  ready=0
  for ((n=0;n<60;n++)); do
    if [[ $(sql -c "SELECT count(*) FROM pg_stat_activity WHERE application_name=\$\$hold_for_fixture\$\$ AND wait_event=\$\$PgSleep\$\$") == 1 ]]; then ready=1;break;fi
  done
  [[ $ready == 1 ]]
  mustFail control apply
  wait "$reader"
  old=$(sql -c "SELECT indexrelid FROM pg_index WHERE indexrelid=to_regclass(\$\$public.heartbeat_runs_legion_exposure_v1\$\$) AND NOT indisvalid AND indisready AND indislive")
  [[ $old =~ ^[1-9][0-9]*$ ]]
  mustFail control check
  mustFail control apply
  mustFail control rollback
  mustFail repair "$((old+1))"
  mustFail repair invalid
  mustFail control recover
  sql -c "CREATE INDEX heartbeat_runs_legion_exposure_v1_ccnew ON heartbeat_runs(id)"
  mustFail repair "$old"
  sql -c "DROP INDEX public.heartbeat_runs_legion_exposure_v1_ccnew"
  printf "Interrupted build retained and ordinary mutation refused.\\n"
  repair "$old"
  control check
  new=$(sql -c "SELECT to_regclass(\$\$public.heartbeat_runs_legion_exposure_v1\$\$)::oid")
  [[ -n $new && $new != "$old" ]]
  mustFail repair "$new"
  mustFail repair "$old"
  printf "Exact concurrent recovery and repeat refusal verified.\\n"
  control apply
  oid=$(sql -c "SELECT to_regclass(\$\$public.heartbeat_runs_legion_exposure_v1\$\$)::oid")
  [[ -n $oid ]]
  control apply
  [[ "$oid" == "$(sql -c "SELECT to_regclass(\$\$public.heartbeat_runs_legion_exposure_v1\$\$)::oid")" ]]
  sql <<\SQL
  PREPARE spend(uuid,boolean) AS SELECT count(*) FROM heartbeat_runs WHERE company_id=$1
    AND (cost_accounting_pending=$2 OR COALESCE(usage_json->>$$accountingLateReceiptPending$$,$$false$$)=$$true$$);
  EXECUTE spend(md5($$false$$)::uuid,true);
  EXECUTE spend(md5($$false$$)::uuid,true);
  EXECUTE spend(md5($$false$$)::uuid,true);
  EXECUTE spend(md5($$false$$)::uuid,true);
  EXECUTE spend(md5($$false$$)::uuid,true);
  \o /tmp/sixth.plan
  EXPLAIN (ANALYZE,TIMING OFF) EXECUTE spend(md5($$false$$)::uuid,true);
  \o
  DO $calls$
  BEGIN
    IF (SELECT generic_plans+custom_plans FROM pg_prepared_statements WHERE name=$$spend$$) IS DISTINCT FROM 6::bigint THEN
      RAISE EXCEPTION $$wrong prepared execution count$$;
    END IF;
  END $calls$;
  SET plan_cache_mode = force_generic_plan;
  \o /tmp/generic.plan
  EXPLAIN (ANALYZE,TIMING OFF) EXECUTE spend(md5($$false$$)::uuid,true);
  \o
  RESET plan_cache_mode;
  DO $body$
  BEGIN
    IF EXISTS (TABLE baseline EXCEPT ALL TABLE unsettled) OR EXISTS (TABLE unsettled EXCEPT ALL TABLE baseline) THEN
      RAISE EXCEPTION $$rows changed$$;
    END IF;
    IF NOT EXISTS(SELECT 1 FROM unsettled WHERE id=1699) THEN RAISE EXCEPTION $$missing late receipt$$;END IF;
    UPDATE heartbeat_runs SET cost_accounting_pending=true WHERE id=1;
    UPDATE heartbeat_runs SET usage_json=jsonb_build_object($$accountingLateReceiptPending$$,$$true$$::text) WHERE id=2;
    UPDATE heartbeat_runs SET cost_accounting_pending=false,usage_json=NULL WHERE id=47;
    IF (SELECT array_agg(id ORDER BY id) FROM unsettled WHERE id IN (1,2,47)) IS DISTINCT FROM ARRAY[1,2] THEN
      RAISE EXCEPTION $$incorrect transition$$;
    END IF;
  END $body$;
SQL
  assertPrepared(){ grep -E "((Index( Only)? Scan using|Bitmap Index Scan on) heartbeat_runs_legion_exposure_v1[[:space:]])" "$1"; }
  cat /tmp/sixth.plan
  assertPrepared /tmp/sixth.plan
  grep -q "Execution Time:" /tmp/generic.plan
  mustFail assertPrepared /tmp/generic.plan
  sql -c "EXPLAIN SELECT count(*) FROM unsettled WHERE company_id=md5(\$\$false\$\$)::uuid" | grep heartbeat_runs_legion_exposure_v1
  control rollback
  control rollback
  sql -c "CREATE INDEX heartbeat_runs_legion_exposure_v1 ON heartbeat_runs(id)"
  mustFail control check
  mustFail control apply
  mustFail control rollback
  sql -c "DROP INDEX public.heartbeat_runs_legion_exposure_v1"
  pg_ctl -D "$PGDATA" -m fast -w stop >/dev/null
  pg_checksums --check -D "$PGDATA" >/dev/null
  printf "Isolated exposure checks passed with rollback and collision refusal.\\n"
'
