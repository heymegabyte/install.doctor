# Proposal

## Why

The local package proxy accepts arbitrary HTTP 200 Cargo index bodies and can persist and serve HTML as sparse metadata. This blocks the MEG-1496 Runner build and can recur through fresh, cached, and stale paths.

## What Changes

- Validate Cargo sparse-index entries before caching or serving, including existing fresh and stale cache entries; continue the existing candidate sequence after invalid responses and fail safely if no valid response exists.
- Verify the behavior with isolated fake upstreams, then define an operator-controlled read-only host canary and locked Cargo check.
- Preserve the installed proxy's documented 22 added and two removed lines, including source attestation, npm HTML rejection and Nexus-only theme.tools provenance; reconcile against the installed-source-drift-receipt before implementation.

## Capabilities

### New Capabilities

- `cargo-sparse-index-integrity`: Validate sparse index metadata across proxy fetch and cache paths.

### Modified Capabilities

None.

## Impact

The canonical workstation proxy and its daemon integration tests are affected. No registry bypass, cache deletion, service restart, credential change, deployment, or live policy change is authorized by this design pass. Non-Cargo repositories and Cargo crate downloads retain existing behavior.
