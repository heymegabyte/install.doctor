## ADDED Requirements

### Requirement: Verify reviewed bootstrap signer identities
The offline bootstrap workflow test SHALL reject release or renewal pins inconsistent with the respective script bytes without executing either signer.

#### Scenario: Drift or override
- **WHEN** a signer changes, its digest differs or another assignment shadows the reviewed pin
- **THEN** the suite fails with a diagnostic specific to release or renewal

#### Scenario: Verified identities
- **WHEN** each signer matches its unique reviewed pin
- **THEN** both identity checks pass and all other workflow checks still run
