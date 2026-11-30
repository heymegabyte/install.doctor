# Preserve dconf settings before refreshing exports

- **Architect:** Codex
- **Architect Role:** assigned

Create an owner-private backup directory and copy the existing settings into it before any dump. Propagate a copy failure. Write each export to a sibling temporary file and replace the destination only after the dump succeeds. Keep the existing Chezmoi diff and Linux gating. The broader cross-platform backup policy stays in issue #129.
