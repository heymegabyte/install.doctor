# aid-core Specification

## Purpose
Keep the software and artifact catalog consumers covered by the Aid Core build and typed lint gate so standalone validators stay aligned with the package declarations.

## Requirements

### Requirement: Aid Core checks the catalog artifact validator

The normal Aid Core package checks SHALL type-check and strictly lint the standalone catalog artifact validator using the built immutable artifact descriptor declaration.

#### Scenario: Verify the catalog contract consumer

- **WHEN** the normal Aid Core package test runs
- **THEN** the TypeScript and strict ESLint checks cover the standalone catalog artifact validator.

### Requirement: Aid Core checks the software catalog verifier

Aid Core's normal package checks SHALL type-check and strictly lint the standalone software catalog verifier against the built Aid Core schema declaration.

#### Scenario: Verify the software catalog consumer

- **WHEN** the normal Aid Core package test runs
- **THEN** the TypeScript and strict ESLint checks cover the standalone software catalog verifier.
