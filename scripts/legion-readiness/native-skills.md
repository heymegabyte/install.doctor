# Local website and OpenSpec guides on Legion

The operator installs the published theme.tools website skill and the OpenCode guide for applying an authorized change. Paperclip continues to choose the owner and schedule. A workspace can supply its own higher-priority skill. Presence on the host never proves selection inside a run.

## Sources and staging

Use the normal Legion service account on Linux with Node 24.22.2 or a compatible version. The existing private root and its `portable` directory must be physical, user-owned directories with mode 0700. The three existing profile directories must be physical, user-owned and protected against world writes.

1. Read `apps/web/public/skills/theme-tools/{SKILL.md,build-site.mjs}` from `heymegabyte/theme.tools` at `8b9e024fca644e32d469b671a3abbc0fa535efb9`. Verify the two byte hashes against `pins`. Retain the module as data with mode 0600. Do not run it against a private brief.
2. Generate the core profile in an empty private directory with OpenSpec 1.16.0 and `openspec init --tools opencode --profile core --no-animation --no-copilot-cloud .`. Review `.opencode/skills/openspec-apply-change/SKILL.md` and confirm its digest. Never initialize the production checkout just to obtain a skill.
3. Run `node scripts/legion-readiness/native-skills.ts id`. Under `~/.local/share/agent-skills-runtime/portable/<id>` stage only the two directories named in `pins` and the three expected files. Use private directories and regular files with no alternate links. Publish the staged directory by a same-filesystem rename with no replacement. If it already exists, verify it in place.
4. Run the tests and `check`. Refuse mismatched digests, additional files, missing directories, preexisting unmanaged links, a mismatched receipt or a busy lease. A new release reports zero registered links.

## Activation and verification

Run from the reviewed revision. Execute one operation at a time.

```sh
node --test scripts/legion-readiness/native-skills.test.ts
node scripts/legion-readiness/native-skills.ts check
node scripts/legion-readiness/native-skills.ts apply
node scripts/legion-readiness/native-skills.ts verify
node scripts/legion-readiness/native-skills.ts apply
```

The second apply must report three registrations and zero changes. The same theme.tools files serve the agents and Claude roots. The OpenCode guide uses its own profile. Check the exact paths and one occurrence of each name in a fresh local client. Use the subscription launcher and metadata-only discovery. Do not record full CLI output or initiate a provider turn.

## Failure and rollback

An interruption after the private receipt is durable can be resumed with `apply`. If a registration changed, stop and reconcile ownership. On a bad discovery result, run `node scripts/legion-readiness/native-skills.ts rollback`, then `check`. The expected count is zero. Keep the immutable payload and prior observations for review. Manual edits to the receipt or the registered targets prevent automatic removal.

The installer does not synchronize company skill selections, modify managed agent links, start workers, grant tools, change authentication or enable a second scheduler. Never run it inside an untrusted workspace.
## Interrupted publication

A partial private file never authorizes a registration. Only a fully written, flushed record is linked into place. An interruption between that link and temporary-file removal can leave two references to the same inode. The next apply or rollback checks the staging name, both inode identities and the expected record before removing the extra reference. An unrelated second link stops the operation. Abandoned, unlinked staging files have no effect on subsequent operations and can be reviewed separately.
