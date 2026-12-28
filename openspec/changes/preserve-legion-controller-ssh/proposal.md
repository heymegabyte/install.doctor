# Preserve the host SSH policy inside Paperclip

Codex owns the host migration and this change. The Legion controller uses a private WARP resolver mount because host DNS rejects provider names. Inside that user namespace the packaged OpenSSH include appears owned by an unmapped UID. Paperclip fails before connecting to its own registered Legion environment.

Keep the same OpenSSH options and verify effective equivalence without making a connection. Protect the existing controller, user jobs and host configuration. The change covers only the Legion Linux service launcher. It cannot authorize a worker, grant access, clear leases, change enrollment or approve spending.
