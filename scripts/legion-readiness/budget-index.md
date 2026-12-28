# Paperclip exposure query on Legion

The installed Paperclip 2026.1207.0 service calculates pending charges and late receipts together. Its predicate was checked in `@paperclipai/server/dist/services/budget-exposure.js`. The live company count on 28 December read 74,253 buffers and filtered 21,848 rows in 635.990 ms. This is a predicate measurement. Full request timing includes other work.

The isolated PG 17.11 test used 22,100 synthetic records. With five executions of the prepared statement before measurement, the default plan used the new index. The count went from 59.926 ms to 0.050 ms. All record IDs matched. The exercise checked insert-equivalent state transitions, late-only exposure, compound filters, definition collisions, repeat apply, rollback and data checksums. Forced generic plans can still scan. Keep `plan_cache_mode` unchanged. No spend, user data or decisions are stored in the index definition.

## Runbook

1. Review the exact installed service, image, schema, backup state, transaction waits and HBA isolation. The host script verifies Legion, the matching image and service digest before any database operation.
2. Run `bash budget-index.test.sh` on the qualified image. It starts a private disposable PostgreSQL on tmpfs without TCP. The database is synthetic.
3. Read `bash budget-index.sh check`. The output is presence and exact match. Stop on a conflict or invalid index. Wait for a quiet window. Keep the current backup and published artifact.
4. Under the approved maintenance lease, run `bash budget-index.sh apply`. The index builds concurrently. A second operator is refused. PostgreSQL can retain an invalid index after an interrupted build. Preserve it for a specific reviewed repair.
5. Repeat `check` and compare `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)` on the same reviewed read-only predicate. Check healthy startup, issue activity, accounting latency, write throughput and errors independently. Exact counts may change as activity continues.
6. For a regression, use `bash budget-index.sh rollback` on the same reviewed installation. Verify both flags are false. Leave unrelated indexes, recorded usage and budget enforcement alone.

The [PostgreSQL concurrent index procedure](https://www.postgresql.org/docs/17/sql-createindex.html) requires its own statements. The [partial index planner rules](https://www.postgresql.org/docs/17/indexes-partial.html) explain the generic-plan sensitivity. Re-qualify on server upgrades before applying the procedure.

The check requires the named index in the sixth prepared execution and confirms the execution count in the session. It verifies that a forced generic plan is rejected by the same check. These settings affect only the disposable database.

## Recovery after interrupted validation

If a build times out, inspect the specific index, its definition, readiness, validity, table, OID and any siblings in the public catalog. Check current activity, independent DDL ownership and the last backup. A failed build does not authorize a general repair. Keep the originally observed OID in the operator record.

For an independently approved build retained as ready, live and invalid with no sibling, run `bash budget-index.sh recover <observed-oid>`. This explicit operation takes the existing lease and performs a single [online reindex](https://www.postgresql.org/docs/17/sql-reindex.html). PostgreSQL can wait for transactions holding old snapshots. The session allows a 60 second lock wait within the 120 second statement deadline. It never terminates a caller. On any error, check the catalog again before taking further action. Preserve any transient siblings. Do not retry an uncertain operation.

Confirm a changed index OID with identical definition, no transient siblings, valid and ready flags, planner use, live service health and write progress. Use the ordinary check for repeated verification. Recovery deliberately refuses a valid index and a stale OID. The qualified rollback remains available for a valid index. No operator command rewrites catalog flags directly.
