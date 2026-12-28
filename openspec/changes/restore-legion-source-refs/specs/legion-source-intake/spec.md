## ADDED Requirements

### Requirement: Recover missing worktree references

The operator SHALL restore an absent local branch only from the matching remote revision in a verified detached repository.

#### Scenario: Verified target

- **WHEN** the active project, workspace, approved branch and pinned source all agree
- **THEN** a newly created ref resolves and HEAD, tracking refs and workspace files remain unchanged.

#### Scenario: Unsafe conditions

- **WHEN** the ref, owner, project status, source or local checkout differs from the receipt
- **THEN** no reference is created or replaced.

#### Scenario: Conflicting ownership

- **WHEN** an idle linked record refers to another owner, or an issue still has a live claim
- **THEN** block the repair and preserve existing references.
