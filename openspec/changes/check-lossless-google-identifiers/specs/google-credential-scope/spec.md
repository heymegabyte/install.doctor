## ADDED Requirements

### Requirement: Lossless scope identifiers

The preflight SHALL accept decimal strings and nonnegative safe integers only for the project number, parent ID and service-account unique ID.

#### Scenario: Ambiguous observed identifier

- **WHEN** an observed numeric identifier exceeds safe integer precision
- **THEN** the associated identity fails verification even when its rounded text matches the plan

#### Scenario: Ambiguous reviewed identifier

- **WHEN** a plan contains a numeric identifier outside safe integer precision
- **THEN** the preflight rejects the plan before reading provider metadata

#### Scenario: Service account status is malformed

- **WHEN** the response includes a disabled field other than the boolean false
- **THEN** the checker reports a scope mismatch, while allowing an omitted field for an enabled account

#### Scenario: Reviewed identifiers have the wrong JSON type

- **WHEN** the project ID or either email is an array instead of a string
- **THEN** preflight rejects the input before invoking the Google CLI

#### Scenario: Configured operator differs from the reviewed operator
- **WHEN** the active Google CLI profile names a different user
- **THEN** the checker SHALL return an operator mismatch before access to project or account metadata, even if passing the account flag would have masked the difference

#### Scenario: Number token rounds to an integer
- **WHEN** a reviewed or observed identifier is a fractional or exponential number token
- **THEN** the checker SHALL reject the identifier even if JSON conversion produces a safe integer

#### Scenario: Duplicate object keys conceal an identity mismatch
- **WHEN** two keys decode to the same name in one object of a plan or Google response
- **THEN** reject the plan before invoking the CLI or stop verification on that response
- **AND** allow the same name in separate objects and punctuation inside strings

#### Scenario: Ambiguous command or configuration selection
- **WHEN** the caller supplies extra arguments or plan fields, an option-like operator, an invalid user-managed service account ID, or a named configuration override
- **THEN** the checker stops before any Google command and does not log supplied metadata
