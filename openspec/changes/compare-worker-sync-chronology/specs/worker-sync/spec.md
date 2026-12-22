## ADDED Requirements

### Requirement: Compare scoped execution chronology offline

The comparator SHALL return only a chronology label for a complete, recent, same-scope metadata observation without contacting providers or changing the historical check.

#### Scenario: Source changed after success

- **WHEN** the latest source edit follows the confirmed successful job and no newer attempt exists
- **THEN** return source_newer

#### Scenario: Quiescent source

- **WHEN** the source predates the matched success and the current observation covers subsequent history
- **THEN** return success_after_change without claiming delivery

#### Scenario: Evidence is incomplete

- **WHEN** scope, coverage, attempt, timing or status is ambiguous or inconsistent
- **THEN** return unverified without echoing the input
