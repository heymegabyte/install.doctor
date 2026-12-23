# Complete evidence before access probes

**Architect:** Codex

**Architect Role:** assigned

One owner on Install Doctor main 63300aed. Limit work to the two scripts, regression tests and this change. Allow twelve minutes for qualification and independent review. The destination module must still run alone. The workload module imports the same decoder.

Use the provider's [folder list](https://infisical.com/docs/api-reference/endpoints/folders/list), [pagination guidance](https://infisical.com/docs/api-reference/overview/pagination) and [single secret response](https://infisical.com/docs/api-reference/endpoints/secrets/read). A count is optional in the folder response. When supplied, require exact agreement. Reject continuation links, extra payloads and contradictory status fields. Check only fields used as decision records. Leave user metadata and labels opaque.

Keep the existing request order and bounds. An incomplete destination stops both workload probes. An invalid positive control prevents both reciprocal probes. A successful reciprocal response indicates unexpected access even when its content cannot be trusted. Never parse, store or display that content.

Test both directions with network access disabled. Read back the published revision and rerun the independent OAuth fixture before updating operator instructions. Restore the prior instructions for diagnosis only if verification fails. Keep provider readiness unverified until separate authorized checks succeed.

## Independent lifecycle review

The [project response](https://infisical.com/docs/api-reference/endpoints/projects/get-project) includes deletedEnvironments. The two standalone readers accepted an active ID even when it also appeared in that collection. Bring the same check to both separately pinned readers. Require the documented array and usable identity fields. Reject the selected environment ID in that list. Reusing a slug with a different ID is compatible with a new environment. Test the named and root paths separately.

A reciprocal success invalidates the isolation test. It cannot establish what data was served. The [v4 handler](https://github.com/Infisical/infisical/blob/main/backend/src/server/routes/v4/secret-router.ts#L379-L389) can select a service token's own path. Use separate machine identities for an authorized test.
