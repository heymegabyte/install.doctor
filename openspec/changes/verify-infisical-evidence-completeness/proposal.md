# Withhold access checks on incomplete Infisical evidence

**Architect:** Codex

**Architect Role:** assigned

## Why

The named-folder preflight can accept a matching folder on a partial page. The reciprocal workload test can treat contradictory replies as valid isolation evidence. The native sync reader already rejects these cases.

## What Changes

Require complete direct replies and consistent project, environment, folder and positive canary records before accepting the respective result. Keep all failure receipts free of values. Never follow a continuation or parse a negative probe body.

## Impact

Only the reviewed destination and workload readers and their offline fixtures change. Keep Google identity, root Worker sync, permission and activation checks separate. No provider calls or grants are required for this change.
