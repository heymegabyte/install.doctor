## ADDED Requirements

### Requirement: Preserve source and release boundaries during integration
The integrated project SHALL preserve the current protected release branch and signer controls while adding compatible source behavior to main.

#### Scenario: Compare divergent provisioning versions
- **WHEN** a provisioning feature exists in a distinct release history
- **THEN** integration preserves its compatible behavior, the latest strict checks and the active release authorization policy

#### Scenario: Exclude a private or unverified candidate
- **WHEN** a candidate contains private workstation state or would alter an unverified production boundary
- **THEN** the integration records why that content remains separate and preserves its original revision for the owner
