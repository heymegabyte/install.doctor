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

## Optional renderer and verification guides

This release adds three Markdown guides. The default operation still selects the original theme and apply release. The two releases share the same lock and use independent receipts. Neither grants tools, changes account settings or opts a project into execution.

### Prepare the payload

- Use [the reviewed agent-skills procedure](https://github.com/heymegabyte/agent-skills/blob/5e8d3cc0de744b95cfe2a6d0c387f2ed90d53c6f/docs/portable-web-guides.md) for `json-render-core` and `json-render-react`. Use the pinned sources, the offline projection and its verification step. Stage only the resulting two named folders. Retain upstream licensing with the source.
- In an empty temporary home, set `HOME`, `XDG_CONFIG_HOME` and `OPENSPEC_TELEMETRY=0`. With OpenSpec 1.16.0 set the file at `openspec config path` in that temporary home to `{"profile":"custom","workflows":["verify"],"delivery":"skills"}`. Create an empty `review` directory and run `openspec init --tools codex,opencode,claude,gemini,antigravity --profile custom --no-animation --no-copilot-cloud review`.
- Require SHA-256 `b7cffa7efb886ba77e41e6225df7e69bc58e9be1fa7a081398012f7207cb5ad9` on `review/.agents/skills/openspec-verify-change/SKILL.md`. Omit exactly the optional line `allowed-tools: Bash(openspec:*)` including its final newline. Stage that file in `openspec-verify-change`. Fail on any difference from the three hashes in `guidePins`.
- Run `node scripts/legion-readiness/native-skills.ts id guides` from the trusted release directory. Place the three directories in one private staging directory on the same filesystem as `portable`. Use mode 0700 on directories and 0600 on regular files with no additional links. Publish it atomically to `portable/<id>` without replacing anything. If already present, verify every file in place before proceeding.

### Check, register and recover

1. From a neutral directory, check fresh OpenCode, Claude Code, Gemini CLI and Codex skill listings and any intended workspace overrides. Resolve unrelated ownership or a higher-priority copy before enabling the release. Leave user-owned registrations alone.
2. With the same trusted script, run `verify` on the original release and `check guides` on the optional one. An initial check should find zero registrations. Inspect any partial receipt before recovery. Only this operator should write skill links during the change.
3. Run `apply guides`, `verify guides`, then `apply guides` again. Expect six links under the two shared client roots, zero changes on repeat and one entry per name per fresh client. Check each resolved digest, verify the original release again and keep a redacted record outside Git. Check the actual workspace separately before claiming worker use.
4. After interruption, inspect `guides.receipt`, the payload and any `.guides-*.pending` twin. A matching receipt permits resuming the missing links with `apply guides` or removing owned links with `rollback guides`. An unexpected target, altered receipt or payload drift requires owner review. Never delete a conflicting file to pass the check.
5. After rollback, require zero registrations via `check guides`, a clean `verify` for the original release and a repeat of client discovery. Preserve the payload for investigation. Never use the unqualified rollback operation for this optional release.
