**Architect:** Codex
**Architect Role:** assigned

## Why

The single initial profile observation can become stale during project or service account lookup. Matching resource metadata then produces a misleading verified receipt.

## What Changes

- Require stable operator and override observations around both lookups.
- Keep the command interface, status vocabulary, and standalone launcher contract.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `google-credential-scope` requires repeated operator checks before positive evidence.

## Impact

Two additional local config reads on a successful path. The pinned launcher requires a separately reviewed digest update. No provider, profile or runtime changes.
