# Recover the interrupted exposure build

- **Architect:** Codex
- **Architect Role:** assigned

Use [PostgreSQL 17 REINDEX](https://www.postgresql.org/docs/17/sql-reindex.html) in its explicit single-index concurrent form. This is the documented way to rebuild this invalid index online. Avoid terminating the callers holding older snapshots. Avoid any catalog updates or drop-and-recreate gap. Cooperative operators must hold the same maintenance lease. Independent DDL owners must be idle.

Record the failed build and inspect pg_index, object identity, readiness, uniqueness, definition, table, sibling names and pg_stat_progress_create_index first. Use a longer bounded wait only for this operator's reindex. A second interruption or a transient sibling requires a new investigation. Never delete temporary indexes automatically. Verify valid state and compare an unchanged read predicate before and after. The existing rollback applies only to a healthy exact index.
