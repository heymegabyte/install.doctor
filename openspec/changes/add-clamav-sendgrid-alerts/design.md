# ClamAV alert delivery design

**Architect Role:** assigned

## Event sources

Use fixed event arguments at the existing clamd `VirusEvent` hook, at FreshClam's `OnErrorExecute` hook and from the existing macOS quarantine watcher. Let each event describe its actual source. A daemon detection does not establish that a file was moved, and a quarantine directory watch identifies a directory change. Keep scan scope, signature update cadence and quarantine behavior intact.

## SMTP and configuration

Use the managed alert sender with an explicit configuration path so daemon working directories do not affect delivery. Send plain-text messages through `smtp.sendgrid.net:587` with required STARTTLS and certificate verification. Authenticate with the literal SMTP user `apikey`.

Read `/etc/clamav/alert-smtp.conf` as data. The operator supplies three ordered lines containing the verified sender address, recipient address and SendGrid API key. The file is root-owned, readable by the ClamAV service group and mode `0640`. Keep the key out of source, diagnostics and child arguments. Require single addresses and reject malformed values before passing them to the transport. Treat daemon-provided data as message body text and keep it out of shell commands and email headers.

Log a concise local diagnostic when configuration is absent, malformed or unreadable, or when delivery fails. Bound the transport duration and preserve ClamAV scanning, quarantine and signature-update behavior independently of mail transport.

## Migration and verification

Remove the superseded credential template and Homebrew link from the managed source. Operators should review previously deployed `.env` files or links before removing them and install the private replacement with access for the configured service account. Document a synthetic mailbox delivery check and verify hook arguments and failure behavior locally with a fake transport before any live send.

References: [ClamAV configuration](https://docs.clamav.net/manual/Usage/Configuration.html), [SendGrid SMTP configuration](https://www.twilio.com/docs/sendgrid/for-developers/sending-email/integrating-with-the-smtp-api).
