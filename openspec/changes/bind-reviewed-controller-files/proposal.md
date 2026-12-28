# Mount reviewed Paperclip service files on Legion

**Architect:** codex

**Architect Role:** assigned

## Why

The running Paperclip installation is versioned. Replacing package files would obscure the support baseline. The CEO recovery needs a reversible application overlay that keeps the current launcher and provider references.

## What Changes

- Stage a dedicated, preflight-only by default launcher for two verified JS files.
- Require the same host, user, real paths, private release and current original launcher. Bind only those two files inside the controller's existing namespace.
- Test drift, path substitution, a disposable mount, startup selection and reversal without touching the live unit.

## Capabilities

### New Capabilities

- `reviewed-paperclip-mounts` covers the release-specific, one-controller host contract.

## Impact

No provider keys, second scheduler, new daemon, boot-time setup, global DNS change or modification to the installed package. The existing operator owns promotion after review and a safe drain.
