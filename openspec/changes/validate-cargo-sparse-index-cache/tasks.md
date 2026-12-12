# Tasks

## 1. One accountable implementation unit

- [ ] 1.1 Assign one owner for implementation through verification; compare the installed-source-drift-receipt to the deployed and canonical sources and document preservation of all 22 added and two removed lines before editing.
- [ ] 1.2 Add isolated loopback fake-upstream and temporary-cache regression tests covering the design's valid, invalid, fresh, stale, candidate, HEAD, path, upstream 404/410/451, missing versus valid stale and mixed transient/corrupt candidate ordering, conditional headers and unexpected 304 with valid and invalid local entries, transport exceptions and unrelated-route cases; demonstrate the existing defect with failing tests and prevent external network access during the fixture.
- [ ] 1.2a Run Cargo 1.84.0 (pinned Rust 1.84.0 toolchain) against the isolated fixture for valid index and each missing-entry status; record its exact version, fixture inputs, results and network isolation.
- [ ] 1.3 Implement scoped sparse metadata validation and safe candidate/cache behavior; run the focused daemon tests and confirm valid bytes and existing policy are preserved.
- [ ] 1.4 Document the validator's scope, cache handling, installed drift reconciliation and operator procedure; review the diff for preserved attestation, npm HTML rejection and Nexus-only theme.tools provenance.

## 2. Integrated verification

- [ ] 2.1 With separate operator authorization for any deployment, execute the read-only host canary described in design.md and record sanitized status, content type, cache tag and body-validation outcomes for aws-config and aes-gcm.
- [ ] 2.2 In the MEG-1496 checkout, record the commit and Cargo.lock digest and run `cargo check --locked` with existing configuration and no registry overrides; record sanitized output and exit status.
