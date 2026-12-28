## Decision

The trusted controller operator verifies current GitHub refs independently and binds a short-lived receipt to a workspace, a digest and an expected detached HEAD. Reject stale or damaged receipts, bundle substitutions, untrusted paths and conflicting project ownership. Check active projects again before an atomic create-only Git transaction. Avoid reusing a checkout for edits. Publication still requires an independent checkout and the existing review path. Older or renamed repositories remain blocked until their actual identity is known.

A verified pack can be imported without updating a ref. Require complete commit and tree objects and unchanged HEAD. Use [git bundle](https://git-scm.com/docs/git-bundle) for incremental transfer and [git update-ref](https://git-scm.com/docs/git-update-ref) for atomic compare-and-create. Tracking refs are outside this repair. If the approved upstream changes, stop and re-qualify. Never use this command to select a different default branch or to promote an unverified release.

MEG-1786 identified identical Git status text after a second edit to an already modified file. Reserve the local worktree exclusively for importers, hash the index and changed file contents, and compare them around the branch transaction. Reject stale reservations, replaced locks or concurrent edits. The reservation coordinates participating importers. External editors do not honor this lock. Preserve their edits and report any postflight drift.

## Controller exclusion

MEG-1787 found an admission gap while hashing the worktree. Lock the same issue rows used by the installed Paperclip execution-claim path after hashing. Briefly protect the owning project, workspace, associated execution workspaces and company pause flag. Use NOWAIT, bounded statements, an idle and absolute transaction timeout, and unconditional rollback. Do not update any board record. Reject conflicting runtime operations and claim activity. Recheck the source proof at the actual commit point. Refuse a busy workspace and retain any imported objects without a new ref.

MEG-1788 reproduced missing subtrees under a pin already reachable from a tracking ref. Verify the full reachable history from the pin without excluding existing refs. Cover missing trees and files on initial and repeat admissions. Apply the same check to an already-present branch.

MEG-1793 reproduced a race with lease renewals after the readiness read. Protect existing runtime leases, operations and runs with the same short NOWAIT reservation. Include operations linked through a project issue or run with no current execution workspace. Validated foreign keys on the locked parent rows exclude new linked children. Qualify with separate PostgreSQL sessions for renewals, state transitions, new children and pause requests before promotion.

MEG-1794 exposed an owner-filter mismatch and ambiguous postflight name. Lock every parent used by eligibility independent of its company field. Reject inconsistent company ownership in all five participating tables. Test competing insertions and owner transitions in two sessions. Resolve only the fully qualified branch with show-ref --verify, including when a tag has the same short name.

MEG-1795 found two omitted run references. Select the union of runs pointing to the project’s issues and runs claimed by either checkout or execution. Use the same SQL definitions for locking, owner rejection, leases and operation lookup. Account for owner-issue and owner-run leases and workspace-linked issues. Include a queued stale reverse claim even when it has no forward link. Verify both directions under competing writes.

MEG-1797 identified a workspace-only reverse issue link. Treat every issue or execution workspace in the project as an ownership root. Test links in both directions, including workspace derivation and source issues. Reject any neighbor with another project or company, including absent ownership. Because every accepted neighbor must be a project root, foreign graphs never need traversal. Hold parent row locks before the terminal read so a new foreign-key attachment cannot race the operation.

MEG-1798 reproduced an idle claim pointing to a run linked to a different project. Lock each project workspace parent, reject foreign endpoints on every selected lease, operation, issue, run and workspace, including reverse claims and sibling workspaces. Exclude unexpired issue claims. A non-null optional link must be a member of the same locked set. Verify existing and concurrent cross-project links with a second connection.

MEG-1799 found that a dangling symbolic reference can be absent from enumeration. The tested Git 2.54 transaction rejected dangling main at prepare, while an unresolved tracking link could pass as absent. Demand a separate proof of absence for both names before import and again in the write callback. Test each name at both phases and preserve the symbolic target.
