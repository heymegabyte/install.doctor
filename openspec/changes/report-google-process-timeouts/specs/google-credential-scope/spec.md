## ADDED Requirements

### Requirement: Attribute local process timeouts without granting access

An opted-in basic reader SHALL report only a confirmed local timeout at config, projects or iam with unverified evidence and an unsuccessful exit.

#### Scenario: A local deadline expires
- **WHEN** a read has no exit status, ETIMEDOUT and the configured termination signal
- **THEN** include only the bounded operation name alongside the ordinary failed result

#### Scenario: The profile changed during the read
- **WHEN** the subsequent operator check invalidates an earlier project or service-account observation
- **THEN** discard the earlier evidence and its diagnostic

#### Scenario: No positive timeout evidence
- **WHEN** the caller omitted the option or a signal, timeout code or null status is missing
- **THEN** retain the prior output without a timeout field
