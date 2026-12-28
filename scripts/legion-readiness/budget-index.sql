\set ON_ERROR_STOP on
SET application_name = 'install.doctor Legion exposure qualification';
SET search_path = pg_catalog, public;
SET statement_timeout = '120s';
SET lock_timeout = '2s';
SELECT :'mode' IN ('check','apply','rollback','recover') AS mode_ok, :'mode'='recover' AS repairing,
       :'mode' = 'apply' AS creating, :'mode' = 'rollback' AS removing \gset
\if :mode_ok
\else
  DO $$ BEGIN RAISE EXCEPTION 'Unrecognized maintenance mode'; END $$;
\endif
DO $$
BEGIN
  IF current_database() <> 'paperclip' OR pg_is_in_recovery()
     OR current_setting('server_version_num')::int NOT BETWEEN 170000 AND 179999
     OR to_regclass('public.heartbeat_runs') IS NULL THEN
    RAISE EXCEPTION 'Wrong database, version or role';
  END IF;
  IF (SELECT count(*) FROM information_schema.columns
    WHERE table_schema='public' AND table_name='heartbeat_runs'
      AND (column_name,data_type) IN (('company_id','uuid'),('agent_id','uuid'),
        ('usage_json','jsonb'),('cost_accounting_pending','boolean'))) <> 4 THEN
    RAISE EXCEPTION 'Table contract changed';
  END IF;
  IF NOT pg_try_advisory_lock(hashtextextended('install.doctor:legion:exposure:v1',0)) THEN
    RAISE EXCEPTION 'Another operator owns the maintenance lease';
  END IF;
END $$;

CREATE TEMP VIEW exposure_identity AS
  WITH target AS (SELECT to_regclass('public.heartbeat_runs_legion_exposure_v1') AS id),
  observed AS (
    SELECT target.id::oid AS object_id, i.indisvalid,
           COALESCE(i.indisready AND i.indislive AND NOT i.indisunique AND NOT i.indisprimary AND
             i.indrelid='public.heartbeat_runs'::regclass AND
             pg_get_indexdef(i.indexrelid)=$definition$CREATE INDEX heartbeat_runs_legion_exposure_v1 ON public.heartbeat_runs USING btree (company_id, agent_id) WHERE (cost_accounting_pending OR (COALESCE((usage_json ->> 'accountingLateReceiptPending'::text), 'false'::text) = 'true'::text))$definition$,false) AS matches,
           NOT EXISTS (
             SELECT FROM pg_class c
              WHERE c.relnamespace='public'::regnamespace
                AND c.relname ~ '^heartbeat_runs_legion_exposure_v1_cc(new|old)[0-9]*$'
           ) AS no_sibling
      FROM target LEFT JOIN pg_index i ON i.indexrelid=target.id
  )
  SELECT object_id IS NOT NULL AS present, matches AND indisvalid AS qualified,
         matches AND NOT indisvalid AND no_sibling AS recoverable, object_id, no_sibling
    FROM observed;

\if :repairing
  SELECT COALESCE(recoverable AND :'expected_oid' ~ '^[1-9][0-9]{0,9}$'
           AND object_id::text=:'expected_oid'
           AND NOT EXISTS (SELECT FROM pg_stat_progress_create_index),false) AS safe
    FROM exposure_identity \gset
  \if :safe
    SET lock_timeout = '60s';
    REINDEX INDEX CONCURRENTLY public.heartbeat_runs_legion_exposure_v1;
    SET lock_timeout = '2s';
    SELECT COALESCE(qualified AND no_sibling AND object_id::text<>:'expected_oid',false) AS recovered
      FROM exposure_identity \gset
    \if :recovered
    \else
      DO $$ BEGIN RAISE EXCEPTION 'Recovery incomplete. Inspect all index identities.'; END $$;
    \endif
  \else
    DO $$ BEGIN RAISE EXCEPTION 'Recovery refused. Inspect identity, state, siblings and progress.'; END $$;
  \endif
\else
  SELECT present, (no_sibling AND (NOT present OR qualified)) AS safe FROM exposure_identity \gset
  \if :safe
  \else
    DO $$ BEGIN RAISE EXCEPTION 'Unexpected or invalid index. Preserve for operator review.'; END $$;
  \endif
\endif
\if :creating
  \if :present
    \echo Existing index matches
  \else
    CREATE INDEX CONCURRENTLY heartbeat_runs_legion_exposure_v1 ON public.heartbeat_runs (company_id,agent_id) WHERE (cost_accounting_pending OR COALESCE(usage_json->>'accountingLateReceiptPending','false')='true');
  \endif
\endif
\if :removing
  \if :present
    DROP INDEX CONCURRENTLY public.heartbeat_runs_legion_exposure_v1;
  \endif
\endif
SELECT *, CASE :'mode' WHEN 'recover' THEN qualified AND no_sibling WHEN 'apply' THEN qualified WHEN 'rollback' THEN NOT present
    ELSE NOT present OR qualified END AS verified FROM exposure_identity \gset
\if :verified
  SELECT present, qualified FROM exposure_identity;
\else
  DO $$ BEGIN RAISE EXCEPTION 'Index readback failed'; END $$;
\endif
SELECT pg_advisory_unlock(hashtextextended('install.doctor:legion:exposure:v1',0)) AS released \gset
