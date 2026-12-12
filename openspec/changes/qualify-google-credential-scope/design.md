## Read-only preflight

Pass each command a reviewed JSON file containing identifiers only.
The Google file contains operatorAccount, projectId, projectNumber,
parent.type, parent.id, serviceAccount.email and serviceAccount.uniqueId.
The Infisical file contains origin, organizationId, projectId, environment,
environmentId, path and folderId. Keep exact identities in approved
operator-controlled configuration.

The Google checker uses the selected configured CLI account and calls
project and service account metadata reads. The Infisical checker expects
an independently configured INFISICAL_TRUSTED_ORIGIN and a broker-provided
INFISICAL_METADATA_TOKEN. Supply it through the approved runtime without
printing it or storing it in the scope file. It performs only project and
folder metadata GET operations without following redirects.

A passing preflight proves metadata agreement for the reviewed scope.
Workload permissions, allowed secret access, unauthorized denial, and
recovery require independent evidence. Live issuance remains pending until
the scope is verified and approved. Prefer short-lived access where the
provider supports it.

## Workload access canary

Run `node scripts/check-infisical-workload-access.mjs reviewed-scope.json`
after the two reviewed destinations and their machine identities exist.
The private input has `target` and `control` entries. Each entry uses the
destination fields above plus `digest`, the SHA-256 digest of a distinct
synthetic `GOOGLE_CREDENTIAL_SCOPE_CANARY` value. Both destinations must
be verified by the metadata preflight before testing workload access.

Provide short-lived machine identity access tokens through
`INFISICAL_TARGET_WORKLOAD_TOKEN` and `INFISICAL_CONTROL_WORKLOAD_TOKEN`,
and the independent metadata token and trusted origin described above.
The command validates each workload's own canary before testing the
opposite folder. Imports and reference expansion are disabled. HTTP 403
is affirmative denial. A missing object, expired token or service error
does not count as denial. The receipt contains only statuses, and the
command never reads application keys or writes to Infisical.

This tests the selected access paths. Provider-side identity issuance,
Google credential use, and rotation or revocation still require their
own evidence.

## Stage the Worker bindings

Run `node scripts/stage-worker-oauth-secrets.mjs reviewed-plan.json`
to verify the Cloudflare scope without writing. The reviewed plan
contains accountId, worker, origin, activeVersion, authDatabaseId
and the Google and GitHub callback URLs. Use a scoped
CLOUDFLARE_API_TOKEN from the approved broker. Add approvalId only
after approval is confirmed. A read-only draft can omit it.
The plan carries identifiers only.

Once approved, invoke the same command with `--stage` and stream a
JSON object from the broker on standard input containing exactly
BETTER_AUTH_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET,
GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET. The command checks the
active release, the latest uploaded version, the D1 binding and the
disabled authentication flag before staging. It uploads the bindings
as a new version. Deployment and activation are separate operations.

Cloudflare patches the latest version. Use the existing release
owner and avoid concurrent uploads. The verifier requires the
immediate successor version, the approval-derived tag, all expected
binding names and unchanged active traffic. If the result is
ambiguous, repeat the read-only plan to reconcile the tag before
resubmitting. An unrelated latest version or unexpected version
number requires independent review before deployment.

[Cloudflare Worker version patch API](https://developers.cloudflare.com/api/workers/versions/latest/methods/edit/)
