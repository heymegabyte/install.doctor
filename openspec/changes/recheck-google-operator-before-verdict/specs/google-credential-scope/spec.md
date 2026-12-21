## ADDED Requirements

### Requirement: Require stable operator evidence around resource reads
The preflight SHALL observe the reviewed operator with no auth or endpoint overrides before the first metadata read and after each resource read. It SHALL stop on inconclusive or conflicting observations and withhold all verified claims. The combined child timeout budget SHALL remain below 52 seconds.

#### Scenario: Configuration changes after the project read
- **WHEN** the project matches but the next observation reveals a different account or override
- **THEN** reject the evidence without reading IAM

#### Scenario: Final observation fails
- **WHEN** the profile cannot be verified after IAM returns success or failure
- **THEN** the receipt marks neither resource verified

#### Scenario: Stable profile
- **WHEN** all three observations agree and both resources match
- **THEN** return the existing verified receipt without exposing identifiers
