# Compare direct OIDC trust metadata

**Architect:** codex

**Architect Role:** assigned

Use Google Cloud SDK 569.0.0. Run the existing operator and service-account
check first. Pin the project and the numeric service account ID. Keep account
checks between reads. Select only the reviewed pool, list providers without
a filter and stop at two. A second provider can assert the same subject.
Inspect the service account policy by numeric ID, never by display name.

- [Google federation practices](https://docs.cloud.google.com/iam/docs/best-practices-for-using-workload-identity-federation)
- [OIDC configuration](https://docs.cloud.google.com/iam/docs/reference/rest/v1/projects.locations.workloadIdentityPools.providers)
- [Subject principal syntax](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-other-providers)
- [Service account policy](https://docs.cloud.google.com/sdk/gcloud/reference/iam/service-accounts/get-iam-policy)

This first profile accepts one exact subject only. Unsupported shapes remain
unverified. Compare the reviewed audience explicitly. Permit no additional
members, roles or IAM conditions on the direct binding. Report only the match
category. Keep effective IAM, inheritance, issuance, job authority, permissions
on target resources, release approval and actual workload execution separate.
Operator checks are observations and cannot detect drift reversed between reads.

## Operator procedure

Use Node 24 with the approved operator profile in isolation and a reviewed
checker revision. Keep the two input files private, independent of provider
output and free of credentials. Standard scope-only mode makes no federation
calls. The second file requires separate review of the named workload.

```sh
node scripts/check-google-credential-scope.mjs "$SCOPE" --federation "$TRUST"
```

The trust object has exactly eight string fields.

- `projectId`, `projectNumber` and `serviceAccountId` repeat the approved scope and numeric account identity.
- `poolId` and `providerId` identify a dedicated global pool and OIDC provider in that project.
- `issuer` is a canonical HTTPS issuer without a trailing slash, query, port or user information.
- `audience` is the full HTTPS provider URL under iam.googleapis.com with the numeric project number.
- `subject` is a stable issuer-controlled ID. Limit it to ASCII letters, digits and `_:.@-`, up to 127 characters.

This narrow profile requires one explicit audience, only the
`google.subject` mapping to `assertion.sub` and the exact condition
`assertion.sub == 'SUBJECT'` with the reviewed ID substituted.
The service account must have just the direct, unconditional
`roles/iam.workloadIdentityUser` binding for this subject. Other configurations
require review. Do not remove unrelated grants to satisfy this check.

Stop on any error. A matched result means only that these metadata fields
agreed when read. Confirm the actual issuer guarantees, signing authority,
pool ownership, inherited grants and resource permissions independently.
Verify the approved job separately. No exchanges or impersonation occur
here. The CLI exits 0 for matching metadata, 1 for a hold and 2 for invalid
input. Allow over 105 seconds for the extended command. Use plain scope mode
to roll back the optional reads.

## Verification

Run `node --test openspec/changes/verify-direct-google-federation/verify.test.mjs`.
The suite substitutes the CLI boundary with synthetic records and checks
exact read order, projections, operator drift, unsupported trust, duplicate
keys, negative controls and redacted results. The SDK 569.0.0 resource printer
separately reproduced all three projections with artificial responses. Neither
check verifies production access.
