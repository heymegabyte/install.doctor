## ADDED Requirements

### Requirement: Consistent Google CLI metadata

The Google checker SHALL withhold a positive verdict on evidence that identifies its own failure or incompleteness even when the command exits successfully.

#### Scenario: Inconsistent operator or resource result

- **WHEN** the operator, project, service account, pool, provider or binding evidence contains contradictory diagnostics or a continuation
- **THEN** withhold the affected verdict, preserve the mandatory operator recheck and stop before further resource reads
- **AND** disclose no raw provider diagnostics or principal details

#### Scenario: Complete metadata

- **WHEN** matching evidence is unambiguous with no outstanding errors or pages
- **THEN** retain the previous verdict, read limits and output shape
- **AND** direct metadata agreement leaves workload access unchecked
