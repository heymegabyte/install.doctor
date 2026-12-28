## Why

The 04:22 UTC concurrent exposure index build hit its two-second lock timeout while the service still had active transactions. PostgreSQL retained the exact nonunique, ready, live but invalid index. The ordinary maintenance script correctly refuses it. Budget reads still scanned 22,370 rows.

## What Changes

Qualify a separate, explicit recovery mode for this one definition. Require an operator-observed index OID, a matching catalog, no transient siblings and the existing maintenance lease. Use PostgreSQL's concurrent reindex procedure. Preserve all ordinary refusals.

## Capabilities

### New Capabilities

- `legion-exposure-recovery` covers an interrupted build on the qualified controller.

## Impact

A verified recovery leaves one usable index. It never alters application rows, approved budgets, worker ownership, holds, database defaults or normal maintenance policy.
