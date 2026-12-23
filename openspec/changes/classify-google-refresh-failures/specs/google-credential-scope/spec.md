## ADDED Requirements

### Requirement: Attribute failed Google metadata reads without treating outages as challenges
The checker SHALL expose only a fixed reason for failed Google metadata reads, preserve the hold, recheck the operator and never retry or initiate login.

#### Scenario: Explicit challenge
- **WHEN** the CLI reports that reauthentication is required and no conflicting cause is present
- **THEN** the failed step reports reauthentication_required

#### Scenario: Transient read
- **WHEN** a recognized network or service outage is wrapped in a generic refresh message
- **THEN** the failed step reports transient_failure and the checker exits unsuccessfully

#### Scenario: Missing or conflicting evidence
- **WHEN** a failure is interrupted, ambiguous, unrecognized or contains competing instructions and outage evidence
- **THEN** the failed step reports unverified without forwarding diagnostic text or making a dependent read

#### Scenario: SDK challenge while prompting is disabled
- **WHEN** the complete documented noninteractive reauthentication failure occurs alone or in a recognized SDK wrapper
- **THEN** the checker reports reauthentication_required without prompting, retrying or returning diagnostic text

#### Scenario: Quiet failure with contradictory context
- **WHEN** the quiet failure appears in unrelated text, a denial or a transient failure
- **THEN** the result stays unverified and dependent access stays blocked
