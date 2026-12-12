# aid-core-status-consumer Specification

## Purpose
Keep the Desktop Tools status generator checked against the Aid Core product identity contract whenever the package verification suite runs.

## Requirements

### Requirement: Desktop Tools status generation is checked by Aid Core

The normal Aid Core package checks SHALL type-check and strictly lint the Desktop Tools status generator.

#### Scenario: Verify the product identity consumer

- **WHEN** the normal Aid Core package test runs
- **THEN** the status generator is checked against the built product identity declaration.
