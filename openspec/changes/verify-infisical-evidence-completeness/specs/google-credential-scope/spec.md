## ADDED Requirements

### Requirement: Require complete Infisical evidence before workload checks

Named workload qualification SHALL reject incomplete or contradictory evidence without disclosing credential values or fetching additional pages.

#### Scenario: An expected folder is present on a partial page

- **WHEN** the folder response reports additional rows or incomplete results
- **THEN** the destination remains unverified and neither workload is queried

#### Scenario: A canary result contains conflicting status

- **WHEN** a positive control contains a matching digest and an error indication
- **THEN** the positive control fails and neither reciprocal request runs

#### Scenario: An unexpected response indicates access

- **WHEN** a reciprocal request receives a successful response with continuation metadata
- **THEN** the check records unexpected access without decoding the body

#### Scenario: Production identity appears among deleted environments

- **WHEN** the selected ID appears in both collections, or the deletion inventory cannot be verified
- **THEN** stop before the named folder or root sync read
- **AND** a different deleted ID with the same slug does not disqualify the active ID
