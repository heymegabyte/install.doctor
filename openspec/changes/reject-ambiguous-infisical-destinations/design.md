**Architect:** Codex

**Architect Role:** assigned

## Scope and ownership

Install Doctor owns these operator checks. The standalone named-folder module must continue working from a single source file. Keep the separate native Worker sync and Google launcher pins unchanged. Reuse the existing duplicate-name parsing pattern from the standalone native sync checker locally. The workload command already imports the named-folder checker and can use its reviewed input decoder.

## Evidence contract

Keep the independent HTTPS origin and the two metadata GETs. Require an unredirected HTTP 200 with no range indication, a complete UTF-8 JSON document of at most 512 KiB and unique decoded keys within every object. Reject conflicting success or error indicators. Treat 403 as denied and discard untrusted response details. Do not use a credential to recover missing evidence.

Require exactly one row claiming the reviewed slug or environment ID. Both fields must match on that row. Apply the same rule to the leaf name and folder ID, within the selected environment. Reject malformed identifying fields and competing rows before proceeding. An ambiguous project or environment prevents folder lookup. An ambiguous destination prevents the separate workload command from starting its access probes.

Keep the existing identifier-only plan fields and status vocabulary documented in [the original preflight](../qualify-google-credential-scope/design.md). Both command inputs require unambiguous UTF-8 JSON. Object API callers must preserve these guarantees before decoding their own plans. An agreed metadata destination does not prove permission, secret equality, sync health or operator identity.

## Verification and recovery

Run the following from the repository root using Node 24 with networking denied. The tests supply local fixtures only.

```sh
node --test --test-concurrency=1 openspec/changes/reject-ambiguous-infisical-destinations/*.test.mjs openspec/changes/qualify-google-credential-scope/verify-*.mjs openspec/changes/verify-native-worker-sync-metadata/verify.test.mjs
openspec validate reject-ambiguous-infisical-destinations --strict --no-interactive
```

If the provider contract changes, stop workload checks pending review. Revert only these checker and fixture changes together. No provider rollback is required.

## Workload responses

Use the same bounded decoder for successful canary and metadata reads. Do not decode a negative control's body. Only a direct HTTP 403 without range metadata proves denial. Preserve unexpected access for a successful cross-scope status, even a partial 2xx. A redirected or partial response cannot count as a verified read or denial. Require two verified positive controls before cross-scope reads. Keep receipt fields and exit status unchanged.
