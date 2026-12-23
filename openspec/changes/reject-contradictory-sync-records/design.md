# Check the records used to decide sync readiness

**Architect:** Codex

**Architect Role:** assigned

One owner on 79e3ab63. Extend the existing [direct-response checks](../reject-invalid-infisical-responses/design.md) in the standalone Install Doctor module. The installed operator loads one Git blob by digest. Preserve its data URL compatibility and existing envelope allowlist.

Apply the same success and error rules to the specific records whose fields are used in a decision. Inspect the project and every environment, the sync and its environment, connection, folder, destination and options, plus each visible masked record. Treat explicit failure, non-success status codes, partial results, continuation tokens and ambiguous pagination as unverified. Accept explicit complete flags and empty error lists. Never traverse arbitrary dictionaries or parse provider messages. No pagination, retries, new requests, secret values, new diagnostics or scope changes.

Inject synthetic responses into both entry points under a network denial. Assert the exact redacted result and that a rejected project, sync or masked list stops after one, two or three reads respectively. Repeat against the exact staged module through a data URL. Check strict OpenSpec and file scope.

Roll out only after independent review of the published reader and a coordinated launcher and consumer pin update. Preserve historical receipts. On regression stop relying on new observations until the previous pins and safe evidence have been reviewed. No activation or delivery claim follows from this change.

## Offline qualification

Run `node --test --test-concurrency=1 openspec/changes/verify-native-worker-sync-metadata/verify.test.mjs openspec/changes/verify-masked-worker-source/source.test.mjs` at the repository root. Node 24.24.0 passed the original 49 tests. The new fixtures produced 13 failures before the repair. All 73 passed after the repair, both from disk and with only the reader imported from its staged bytes as a data URL. Native coverage of the reader reached 100% of lines, branches and functions. Synthetic tests exercised ten record locations and 22 invalid variants per location. These fixtures do not establish provider availability or prove a live sync.
