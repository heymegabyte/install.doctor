# Compare a source change with a Worker sync

**Architect:** Codex

**Architect Role:** assigned

## Why

The historical check can establish a successful sync from December 14 on a December 22 read. An idle source and an unsynchronized edit need different evidence.

## What Changes

Add an offline, scope-bound chronology check for operator-projected metadata. Preserve the historical checker and its callers. Require the latest attempt and complete source and audit evidence. Report a bounded result without exposing metadata.

## Impact

Only Install Doctor diagnostics and synthetic tests change. No provider access, personal session, scheduled task, credential operation, activation or secret comparison.
