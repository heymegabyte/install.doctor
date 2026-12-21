## ADDED Requirements

### Requirement: Unambiguous named workload destination

The destination verifier SHALL require complete and unambiguous evidence before a named workload check can proceed.

#### Scenario: Ambiguous environment or folder

- **WHEN** a row aliases the approved environment ID or folder ID, or a row lacks a usable identity
- **THEN** the relevant scope is rejected before the next operation
- **AND** the access canary makes no secret requests

#### Scenario: Ambiguous input or incomplete response

- **WHEN** either command input or either metadata reply contains duplicate object names, or a reply is partial, redirected, oversized or invalid
- **THEN** verification fails without disclosing the payload or using the ambiguous destination

#### Scenario: Valid named scope

- **WHEN** one approved environment and one leaf match by both name and identifier in the reviewed project and organization
- **THEN** the verifier returns the existing verified verdict after two metadata GETs
- **AND** a root sync remains outside this contract

### Requirement: Trustworthy workload access controls

The workload command SHALL distinguish verified reads, affirmative denial, unexpected access and inconclusive evidence without reporting provider payloads.

#### Scenario: Unusable positive control

- **WHEN** a workload receives a partial, redirected, oversized, malformed or ambiguous canary reply
- **THEN** its read cannot verify and neither cross-scope probe runs

#### Scenario: Cross-scope evidence

- **WHEN** the positive controls pass
- **THEN** only a direct non-range HTTP 403 counts as denial
- **AND** a direct 2xx cross-scope response is unexpected access, without parsing its body
