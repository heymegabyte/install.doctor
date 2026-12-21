## ADDED Requirements

### Requirement: Verify an existing production Cloudflare Workers sync

The operator SHALL verify one reviewed US Infisical production root sync without reading application secrets or modifying provider state.

#### Scenario: Wrong project or account
- **WHEN** a reviewed field is invalid or the observed project, organization or environment disagrees
- **THEN** stop before the sync request and return only a bounded status

#### Scenario: Unapproved destination
- **WHEN** an identity, path, automatic sync, deletion protection, recursion, variable type, preview, non-secret option or key mapping is inconsistent
- **THEN** return no successful delivery evidence

#### Scenario: Confirmed provider receipt
- **WHEN** both responses match the reviewed scope and the last successful sync has a valid timestamp
- **THEN** return only the verified state and UTC timestamp
- **AND** repeated checks perform exactly two metadata GETs each without retries or redirects
