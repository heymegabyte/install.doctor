# Distinguish a Google challenge from an unavailable metadata read

**Architect:** Codex

**Architect Role:** assigned

## Why

The current Google checker recommends reauthentication even for a server outage wrapped in a generic refresh error. This can interrupt an operator without recovering the failed read.

## What Changes

- Classify explicit Google challenges, transient failures and unresolved failures in the standalone metadata checker.
- Keep every failed read on hold and expose only a fixed status. Preserve scope checks, operator drift checks, budgets and existing live permissions.

## Impact

Install Doctor owns this CLI diagnostic. Google operator guidance and replay consumers require independent pin review. No account changes, retry, service installation or provider calls are part of the repair.
