# openspec-architect-fields Specification

## Purpose
Identify explicit frontier architect assignments in the tracked
OpenSpec inventory without penalizing supported presentation variants.

## Requirements

### Requirement: Validate a single architect assignment in each inspected artifact

The architecture gate SHALL require a single allowed architect identity
and an explicit assigned role in each tracked active proposal or design.

#### Scenario: Equivalent Markdown presentations

- **WHEN** a tracked active artifact declares the same allowed architect using capitalization, a plain field, a blockquote, or a list item
- **THEN** the gate accepts the presentation

#### Scenario: Ambiguous or inadmissible assignment

- **WHEN** the field is missing, duplicated, inadmissible, unassigned, or contained only in a fenced example
- **THEN** the gate reports a failure
