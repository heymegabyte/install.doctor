# Observe visible source metadata

**Architect:** Codex

**Architect Role:** assigned

One Codex owner on 60fc01f5. Limit changes to the existing verifier and this change. Budget eight minutes. Keep existing invocations and their original pin intact.

After the two existing reads, query the [Infisical list endpoint](https://infisical.com/docs/api-reference/endpoints/secrets/list) once with values, expansion, recursion, personal overrides and imports explicitly disabled. Use the same reviewed session and fixed origin. Retain only the visible shared key count and latest update time after exact name, row identity, scope, masking, version and timestamp checks. Ignore comments, annotations, and provider diagnostics.

The [upstream route](https://github.com/Infisical/infisical/blob/d41e1f55abd8de257876e2b7f0e333f001d03e94/backend/src/server/routes/v4/secret-router.ts#L154-L181) accepts the masking options. Missing update times on another deployment leave the check unverified. Describe access can filter rows. Current rows cannot show deletions or prove uninterrupted audit coverage. Recheck independently after deployment. Remove the optional launcher mode to roll back.
