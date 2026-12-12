# Type the blueprint persistence boundary

**Architect:** codex

**Architect Role:** assigned

## Why

Desired state and apply previews receive untyped database rows and use
unchecked HTTP status casts. This obscures the D1 and response contracts.

## What Changes

Type the D1 bindings and selected columns for the desired-state reads
and apply previews. Check the shared preview computation under strict
lint and verify stale revisions and dry-run behavior through the Worker.
