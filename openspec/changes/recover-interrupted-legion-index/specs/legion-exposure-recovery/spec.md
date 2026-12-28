## ADDED Requirements

### Requirement: Bound recovery to the interrupted exposure index

The operator SHALL rebuild only its previously reviewed, invalid, live, ready, nonunique, exact-definition index using the observed object ID and an exclusive maintenance lease.

#### Scenario: Verified interrupted build

- **WHEN** the operation matches the reviewed, interrupted build and no transient sibling exists
- **THEN** it rebuilds concurrently, verifies a new valid index identity and leaves the same exposure rows visible.

#### Scenario: Drift or second failure

- **WHEN** the object ID, state, definition, sibling set or lease differs or another build is active
- **THEN** recovery refuses the change and retains all existing objects for inspection.
