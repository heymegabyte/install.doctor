# Isolate the Legion Daytona provider

## Why

Legion runs Paperclip 2026.1207.0 with an older 2026.1005.0 Daytona driver. The older worker mints a different creation ID than the controller and lacks a hard lifetime. Its dependency resolver also changes shared dependencies during a standard update. Paperclip's plugin workers need the host CA bundle to authenticate TLS on this network.

## What Changes

Codex owns a single, operator-run Legion package transition. Pin the service drop-in, verify the dependency boundary, test an isolated upgrade and reversible switch, and qualify the manifest and worker through Paperclip. Keep admission and environment selection separate.

## Capabilities

### New Capabilities

- `legion-daytona-provider` protects controller trust and the package boundary.

## Impact

This applies to Legion only. Preserve the instance, leases, secret references, all approvals, the local plugin area and neighboring plugins. There is no new scheduled process.
