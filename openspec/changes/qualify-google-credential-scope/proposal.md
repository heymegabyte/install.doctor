## Why

The portfolio needs repeatable Google credential setup. An expired local
login and unconfirmed project ownership currently prevent provider-side
verification for post.vision.

## What Changes

- Verify a reviewed Google project, parent, and service account from
  explicit identifiers and report only readiness states.
- Confirm the matching Infisical organization, workload authority, and
  environment before credential issuance.
- Qualify scoped credential use, denied access, and recovery independently.

## Impact

This change starts with read-only host preflight tooling. Key issuance and
Infisical changes depend on an approved scope and provider availability.
