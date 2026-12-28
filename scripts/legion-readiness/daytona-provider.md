# Paperclip's native Daytona provider on Legion

## Boundary

This manual transition applies only to the reviewed 2026.1207.0 Legion controller and the original 2026.1005.0 package set. The 2026.1207.0 Daytona artifact has manifest 0.1.11, SDK 0.232.0, one registered environment driver, no database migration and no new capabilities. It accepts a whole-minute creation lifetime and uses the controller operation ID. Check [Paperclip's provider contract](https://docs.paperclip.ing/reference/adapters/sandbox-providers/) and [Daytona's lifetime behavior](https://www.daytona.io/docs/sandboxes/) at each upgrade.

The controller needs the original WARP resolver policy. Place the supplied `zz-legion-readiness.conf` after the original launch override. It selects the reviewed 6e2b19da launcher and passes the root-owned Ubuntu trust bundle to plugin children. Keep certificate verification enabled. Use [Node's documented trust settings](https://nodejs.org/learn/http/enterprise-network-configuration). Run the launcher preflight and use a brief ordinary task drain only after confirming no active jobs, checkouts, unresolved budget work or conflicting cleanup. Verify loopback authentication and external health. Restore the previous launcher by removing only the matching override during a second idle window.

## Prepare the provider

1. Confirm an approved window, frozen npm writes, free ZFS space, the existing package and the current registry manifest. Preserve the operator rollback copy on the same dataset. Keep any older unresolved attempt fenced and its reserve intact.
2. Run as the unprivileged controller account. Use a new private directory at `~/.local/state/emdash-paperclip-daytona/preflight-1207/nested`. Copy only the original npm manifest, lockfile and node_modules there with modes preserved. Never include private configuration or plugin state.
3. In that directory install the published `@paperclipai/plugin-daytona@2026.1207.0` with npm 11.19.1, `--save-exact --ignore-scripts --no-audit --no-fund --install-strategy=nested` and a verified public npm source. Check the tarball SHA-256 `784ba49a31e6306612ef234fff85c02a051daff0cb7714fb9687c7e1a5a13099`. Verify the lock's npm integrity, plugin ID and entire staged contents. No credentials are needed. Keep the host registry configuration unchanged.
4. Run `node --test daytona-provider.test.ts` and `node daytona-provider.ts check`. The guard matches an exact pair of measured installations, including file modes, links, and 181 entries in the graph outside Daytona. Different dependency resolution, a concurrent change, or filesystem drift requires fresh review. For another installation, prepare and review a new pair of pinned hashes before rollout.

## Switch and verify

Use an independent human or board review before rollout. Confirm the dashboard, plugin status, work, setup sessions, leases and cleanup queue. Recheck the two-way recovery path in a scratch copy on ZFS. Hold the single maintenance lease throughout the operation. The local database lock serializes operator calls only. Recheck other administrative work separately.

Disable only the Daytona provider using Paperclip's plugin lifecycle. Verify its status and that its worker stopped. Run `node daytona-provider.ts apply` and repeat once. A repeat must have no pending steps. Only the three npm paths are exchanged. The prepared directory then holds the exact previous installation. Local plugins, authentication and the Paperclip database remain in place.

Enable the same registered provider. The installed loader refreshes the manifest on activation. Confirm worker health, unchanged identity and capabilities, creation operation version 1, TTL schema and no additional cleanup activity. Verify controller health and ordinary dispatch. An enabled plugin does not authorize a new sandbox. Require separate admission, a pinned environment, clean secret references and provider-side outcome proof.

## Reverse

Keep the provider disabled while recovering interrupted changes. Check both trees, the control-plane state and ownership again. Run `node daytona-provider.ts rollback`, verify an empty second reversal, and enable the original provider via Paperclip. Confirm the original manifest and worker. Never enable a partially restored package. On unknown drift stop, preserve both directories and refer the evidence to the owner.

## Rehearsal

The initial standard install changed the shared dependency graph. Nested installation preserved every other plugin's runtime resolution. On Legion, the isolated transition resumed after one forced partial swap, completed the remaining two exchanges, repeated with zero changes and reversed three exchanges. Both original digests were restored. Six tests also checked drift, malformed state and exact recovery. These checks qualify the procedure only.
