# Design

**Architect:** codex

**Architect Role:** assigned

## Context

The existing verified launcher uses bubblewrap with a private DNS view and a read-only copy of a packaged SSH include. The controller runs in the normal user service. Changes are limited to the process namespace on Legion. Application code and tests remain in swarml.ink.

## Decisions

- Verify the exact installed launcher and both upstream source hashes before adding read-only mounts. Stage under a private, release-specific directory. The operator supplies the approved file hashes through the release command, binding the service override to verified content.
- Check ownership, file kinds and real paths. Preflight the mount without starting Paperclip. Invoke the existing launcher contract only on explicit selection.
- Use the native task drain under its normal access checks. Refuse competing drains, non-idle work or absent rollback evidence. Check the running files and loopback before declaring success.

## Reversal

Remove only the newly created, unchanged service override under a verified idle window. Reload the user manager and restart the same service. Confirm the original files, launch settings, service health, and normal admissions.

### Final mount verification

An isolated check can only attest to its own view. A same-inode edit to a staged file between preflight and startup must fail inside the final controller namespace. Before executing the original command, require both read-only mount flags and compare the two final SHA-256 digests there. Use a fixed positional command with no interpolation of release inputs. Preserve the original working directory. A disposable regression test modifies the source between copies, verifies that the marker command never runs, then proves the unchanged source starts the marker.
