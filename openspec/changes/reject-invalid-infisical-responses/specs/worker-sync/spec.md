## ADDED Requirements

### Requirement: Reject incomplete or contradictory provider responses
The reader SHALL return only an unverified state at the first uncertain reply, discard diagnostics and never follow a continuation.

#### Scenario: A successful transport carries failed evidence
- **WHEN** the project, sync or masked list carries an error, partial representation or pagination ambiguity
- **THEN** stop at that read without a subsequent request or provider details in the result

#### Scenario: A destination has conflicting identifiers
- **WHEN** Production is ambiguous, a supplied scope identifier disagrees or the successful sync time is invalid
- **THEN** withhold verification even if the expected fields otherwise match

#### Scenario: The direct masked list is complete for the reviewed scope
- **WHEN** every identity agrees and any declared total equals the exact expected visible set
- **THEN** preserve the existing redacted count and timestamps without inferring value equality
