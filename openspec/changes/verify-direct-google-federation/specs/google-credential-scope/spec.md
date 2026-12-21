## ADDED Requirements

### Requirement: Scoped workload federation metadata

The optional trust check SHALL require independent scope and trust inputs
and verify only a dedicated direct binding without changing provider state.

#### Scenario: Dedicated identity matches

- **WHEN** the operator, account, pool, OIDC provider and direct subject binding match the review
- **THEN** the result confirms the direct metadata only

#### Scenario: Trust is missing or ambiguous

- **WHEN** a profile changes or the trust, provider count or binding differs
- **THEN** the check fails without authorizing workloads or disclosing raw responses
