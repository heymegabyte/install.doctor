# control-plane-d1-fixtures Specification

## Purpose
Keep the local SQLite fixture faithful to the asynchronous D1 APIs used to persist and retrieve Control Plane records.

## Requirements

### Requirement: Fixture preserves asynchronous D1 semantics

The local SQLite adapter SHALL return promises from its D1 read and run methods.

#### Scenario: SQLite rejects an invalid operation

- **WHEN** a fixture operation triggers a SQLite error
- **THEN** the adapter returns a rejected promise and preserves the error for the existing assertions
