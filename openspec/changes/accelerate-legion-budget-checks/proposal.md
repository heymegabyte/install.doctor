## Why

The Paperclip 2026.1207.0 budget query on Legion scans an entire run history to find unaccounted or late receipts. The scoped production count at 03:36 UTC took 635.990 ms, removing 21,848 of 22,320 rows. Concurrent requests were waiting on the same buffers. This affects assignment, review and CEO latency.

## What Changes

Add a narrowly scoped, non-unique partial index using PostgreSQL concurrent DDL. Refuse a different table, server generation, same-name collision, unhealthy database, wrong database or unexpected plan. Keep exposure, holds, amounts, windows and budget enforcement unchanged.

## Capabilities

### New Capabilities

- `legion-exposure-read` applies to the trusted Legion control plane.

## Impact

Reversible operator action only. Paperclip owns assignments and lifecycle. No provider purchases, new processes on a schedule or permission changes.
