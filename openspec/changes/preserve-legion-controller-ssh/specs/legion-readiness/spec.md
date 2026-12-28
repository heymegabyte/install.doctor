## ADDED Requirements

### Requirement: Preserve configured SSH policy
The Legion launcher SHALL preserve every effective OpenSSH option, the installed package bytes and the controller resolver scope.

#### Scenario: Qualified host
- **WHEN** the original system-owned include is valid and the WARP resolver file is valid
- **THEN** the isolated client reads identical settings and can resolve the approved provider without exposing settings or credentials

#### Scenario: Drift or unsupported machine
- **WHEN** an ownership, mode, target, resolver or client configuration check fails
- **THEN** qualification fails without replacing a host file, starting an agent or opening an SSH session
