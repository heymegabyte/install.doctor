# Missing local source references

Use this one-time repair when Paperclip requests `main` but the prepared Git repository on Legion has only a detached revision. A run can fail in setup before the model executes. The branch belongs to the source mirror. Workers still need reserved, detached worktrees and the repository's ordinary review and publishing gates.

## Trusted input

1. Confirm the company, active primary Git workspace, GitHub owner, project holds, reservations, canonical origin and host path. Exclude other owners, renamed repositories and different default branches pending a separate decision.
2. Independently read GitHub's current `refs/heads/main`. Use a verified local object or a single-head [Git bundle](https://git-scm.com/docs/git-bundle) named `source.bundle` containing that exact commit. Any excluded predecessor must exist in the destination. Never include credentials, worktree contents or unpublished branches.
3. In a private directory under `~/.local/share/paperclip-cutover/sources.XXXXXXXX/<repository>/`, place the bundle if needed and `ticket.json`. The eight-character suffix comes from a protected temporary directory. Select only the expected keys below.

| Field | Source |
| --- | --- |
| name, project, workspace | Repository slug and Paperclip project and workspace UUIDs |
| ref, pin | Literal main and verified GitHub tip |
| head, tracking | Current detached commit and current origin/main commit or null |
| mode, size, sha256 | bundle with byte length and digest, or present with zero and null |

4. Feed one JSON receipt over the authenticated operator connection on standard input. Include `tip` freshly re-read from GitHub, `observedAt` in epoch milliseconds and `digest` of the exact ticket bytes. A trusted operator supplies this proof. The digest detects transfer drift and does not independently authenticate the owner.
5. Invoke `node source-intake.ts --check sources.XXXXXXXX <repository>` first. Keep the staged files immutable and recheck the tip. Replace `--check` with `--apply` only after independent review. Preserve the private readback per project. Re-verification is safe after interruption.
6. A check validates eligibility, inputs, the bundle header and prerequisites. Applying imports any required objects before the [transactional ref creation](https://git-scm.com/docs/git-update-ref). No existing branch or tracking ref is updated. Changes in HEAD, locks, worktree contents, active runs, company pauses and competing branch creation block promotion.
7. Verify the pinned commit, unchanged HEAD and original worktree state. Do not infer source publication, deployment, worker progress or release authority. For reversal, drain work and verify nobody is using the new branch. Remove only the ref demonstrably created by this operation using `git update-ref -d refs/heads/main "$PIN"`. Preserve all objects, history and user work.

Run `node --test source-intake.test.ts` on Node 24. The suite creates temporary repositories locally and does not use account credentials.

## Concurrent recovery

Each apply exclusively creates `.git/legion-source-intake.lock`. A second importer must stop. The local Git index, staged entries and all modified or untracked non-ignored file contents are fingerprinted. Only their in-memory digests are compared. The importer preserves ignored files and never switches branches. Unexpected submodules and overly large filename inventories fail closed.

After interruption, confirm the reservation owner, process start time, host and ticket. Check the ref tip, workspace status and Git locks before preserving the abandoned reservation in operator-only recovery storage. Never remove an active reservation. Obtain a fresh tip and admission receipt before resuming. A matching created ref is idempotent. A differing value requires a new owner decision.

## Controller reservation

The installed controller claims issue execution under a row lock in `services/heartbeat/queue.js` (`lockIssueExecutionClaim`). Apply takes matching [NOWAIT row locks](https://www.postgresql.org/docs/17/sql-select.html#SQL-FOR-UPDATE-SHARE) after hashing. It also guards company pause, project, workspace, execution workspace and pending run rows. A conflict aborts admission. A check only reads the controller. The operator must be authorized to lock those rows on PostgreSQL 17.

No remote Git operation runs under this reservation. The controller has a 2.5 second transaction timeout, a 1.2 second idle timeout and a 650 ms statement timeout. Check the elapsed time and receipt again before the bounded 550 ms local ref transaction. Always roll back the controller transaction. There is no shared transaction across PostgreSQL and Git. If the connection fails at commit, inspect the exact ref and the remaining working state before retrying.

A two-session qualification on Legion confirmed that the workspace row was free before entry, contended under the reservation and available after rollback. This used a no-write callback and completed in 213 ms. Repeat against an idle approved workspace after a controller or database upgrade. The reservation does not coordinate unrelated editors.

Verify every commit, tree and referenced file from the GitHub pin, including objects already reachable from existing refs and repeat admissions. Use [rev-list](https://git-scm.com/docs/git-rev-list) without negative revisions and [fsck connectivity checks](https://git-scm.com/docs/git-fsck) with an explicit root before creating a ref. Reject missing objects and grafted histories. Connectivity checks detect missing files but do not establish the byte integrity of every pre-existing blob.

Lock all project source parents before the issue, execution workspace, run, lease and operation rows. Inspect both directions of checkout, execution, derivation, source and ownership links. Reject a non-null endpoint outside its project even for completed work or expired leases. An unexpired issue claim blocks the repair. An issue-less run requires a matching local claim to establish ownership. A legal null reference remains optional.

Parent locks and validated foreign keys exclude new linked rows. Confirm those constraints again on upgrades. The controller test uses a newly allocated networkless PostgreSQL container and synthetic records. It covers 39 competing writes, seven pre-existing holds, five owner mismatches, fifteen reverse-link cases and seventeen endpoint checks. Repeat it before using a new release. The real preflight is read only. Only the application stage acquires the reservation.

Use Git with [show-ref --exists](https://git-scm.com/docs/git-show-ref) support. A missing enumeration alone cannot prove absence. Accept exit code 2 only for an absent ref. A dangling local or tracking ref blocks repair. Repeat these checks under the reservation and abort if the final checks exceed 250 ms. The create-only transaction still compares the tracking ref and HEAD. Competing editors remain outside this operator procedure.

Require the files backend and a matching Git common directory. Symbolic references on this backend are loose. Inspect the loose entries immediately before the transaction without starting extra Git processes in the database reservation. Reject an unexpected file, directory, symbolic link or changed tracking value. The transaction compares the resolved refs, including packed refs.
