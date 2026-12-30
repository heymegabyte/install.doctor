## Why
The legacy git-sync relies on exclusions and sends log content. Neither is appropriate for new host recovery snapshots.

## Scope
Add a separate opt-in hourly collector. Use a fixed host registry, owner-reviewed file digests, private repository verification, unchanged-content suppression and an empty Healthchecks signal after readback. Preserve existing jobs and credentials.
