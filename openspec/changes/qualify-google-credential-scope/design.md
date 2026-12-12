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
