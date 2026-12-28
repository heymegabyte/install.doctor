## ADDED Requirements

### Requirement: Preserve budget semantics

The operator SHALL keep all pending and late receipts visible and SHALL use a reversible index only when the provider predicate matches.

#### Scenario: Verified target

- **WHEN** the index is missing or already present
- **THEN** the operator creates it concurrently once or validates the exact definition without altering business rows.

#### Scenario: Unsafe conditions

- **WHEN** the catalog contains an unexpected or invalid index, or another maintenance operator owns the lease
- **THEN** the operator refuses mutation and reports the unresolved state.
