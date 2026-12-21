# Google metadata verification

**Architect:** Codex

**Architect Role:** assigned

The [Google Cloud CLI reference](https://docs.cloud.google.com/sdk/gcloud/reference) documents an invocation-level account override. The installed CLI reproduced this behavior in a temporary profile containing only an example address. The config query must observe the selected profile without injecting the reviewed identity. Keep the reviewed account on both subsequent describe operations. Stop before either request when the active account differs.

Keep project numbers, parent IDs and service-account IDs exact from JSON input through comparison. On Node 24 use the original primitive token during JSON parsing. Reject a decimal fraction or exponent in an identifier even if the numeric value rounds to a safe integer. Preserve safe unsigned integer tokens and decimal strings. Without source-token support treat numeric identities as unverified.

Exercise both CLI command shape and redaction with synthetic data. Rehearse an installed profile mismatch using a network-denied temporary directory. No real account, plan, tenant, workload, API permission, binding or login change is part of the qualification. Run standalone verification with Node 24 from the repository root.

Check the validated JSON text for repeated decoded names in each object. A duplicate can conceal an override, disabled account or mismatched identifier before the reviver runs. Never print the input.

## Invocation boundaries

Only the documented scope fields and a single file argument are supported. Enforce the [Google service account ID syntax](https://docs.cloud.google.com/iam/docs/reference/rest/v1/projects.serviceAccounts/create) for user-managed accounts. A bare account ID must be 6–30 characters. Reject option-like addresses. Refuse a named configuration override instead of silently switching profiles when sanitizing the environment. A dedicated CLOUDSDK_CONFIG remains supported.

Keep [configuration selection](https://docs.cloud.google.com/sdk/docs/configurations) separate from the approved operator. Never infer one from the other. A matching metadata read establishes neither authorization nor a workload identity binding.
