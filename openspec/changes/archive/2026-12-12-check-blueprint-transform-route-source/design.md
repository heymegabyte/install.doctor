# Stateless environment transformations

**Architect:** codex

**Architect Role:** assigned

Reuse the existing Aid Core blueprint validators, digest, export and import.
Keep the same mount position, input parsing and response shapes. Share
the existing comparison function with persisted apply previews.

The supported blueprint schemas pin shell history to hiSHtory. Removing
the unreachable alternate-value comparison leaves valid diff output intact.
