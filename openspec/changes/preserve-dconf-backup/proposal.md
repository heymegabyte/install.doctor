# Preserve dconf settings before refreshing exports

- **Architect:** Codex
- **Architect Role:** assigned

The Linux backup helper copies an existing directory onto a temporary regular file, then continues refreshing exports after the copy fails. Preserve the previous settings before refreshing any file. This advances the Linux portion of Install Doctor issue #129 and Paperclip MEG-68.
