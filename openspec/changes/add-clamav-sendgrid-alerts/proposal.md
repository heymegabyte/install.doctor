# Send ClamAV alerts through SendGrid SMTP

**Architect Role:** assigned

## Why

The clamd hook relies on a JavaScript runtime, third-party modules and an implicit working directory for credentials. The macOS quarantine watcher sends local mail to root. FreshClam has no update error notification.

## What changes

Use one SMTP sender for clamd detections, FreshClam update errors and macOS quarantine watcher events. Use SendGrid over verified STARTTLS. Document per-host configuration, the service account permission requirements and verification with a controlled recipient.

## Impact

The change affects managed ClamAV configuration and the existing macOS quarantine watcher. Keep the existing scan and update jobs and their cadence. No new Linux scan job or change to quarantine behavior is required.

Tracking: [MEG-83](https://swarml.ink/MEG/issues/MEG-83), [install.doctor#153](https://github.com/heymegabyte/install.doctor/issues/153).
