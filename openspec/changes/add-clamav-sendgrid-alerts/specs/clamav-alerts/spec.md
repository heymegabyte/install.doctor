## ADDED Requirements

### Requirement: ClamAV event alerts

The managed ClamAV deployment SHALL support email alerts for clamd detections, FreshClam update errors and macOS quarantine watcher events without changing scan, quarantine or update schedules.

#### Scenario: Clamd detects a match

- **WHEN** a managed clamd instance executes its detection hook
- **THEN** the shared sender attempts a detection alert that does not imply a successful quarantine

#### Scenario: The macOS quarantine watcher fires

- **WHEN** the existing macOS watcher reports a change to the quarantine directory
- **THEN** the shared sender attempts a quarantine-directory alert

#### Scenario: A signature update fails

- **WHEN** FreshClam invokes its configured update error hook
- **THEN** the shared sender attempts an update error alert

### Requirement: Private and bounded SMTP delivery

The shared sender SHALL submit alerts via verified STARTTLS to SendGrid on port 587 using the SMTP username `apikey` and an API key from private runtime configuration.

#### Scenario: Configuration and transport are valid

- **WHEN** a hook runs with a usable private configuration and reachable SMTP server
- **THEN** the sender uses the configured sender and recipient and submits the event in a plain-text message
- **AND** the credential is absent from command arguments and diagnostics

#### Scenario: Configuration or transport fails

- **WHEN** private configuration is missing, unreadable or invalid, or SMTP delivery fails or times out
- **THEN** a local diagnostic records the issue without revealing credentials
- **AND** scanning, quarantine and signature update behavior remains independent of the delivery outcome
