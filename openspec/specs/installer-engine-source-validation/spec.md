# installer-engine-source-validation Specification

## Purpose
Require the normal Installer Engine and Linux structural gates to detect source lint failures as new modules are added.

## Requirements

### Requirement: Installer Engine enforces its strict source lint baseline

Installer Engine tests and Linux structural verification SHALL apply the shared strict typed ESLint profile to all Installer Engine TypeScript source modules without migration exceptions.

#### Scenario: Reject lint errors in a new Installer Engine source file

- **WHEN** a new TypeScript file under Installer Engine source violates a strict lint rule
- **THEN** the normal source lint command reports the finding without any configuration change.
