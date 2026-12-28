## Context

The preferred website skill is published by theme.tools. The host runs OpenSpec 1.16.0. Its OpenCode adapter generates instructions for applying previously authorized changes. The two sources have independent lifecycles and must be qualified together.

## Decisions

- Keep one verified copy of each payload in a private release directory. Link the shared website skill for clients that read the user agents and Claude skill roots. Link only the OpenCode-specific implementation guide in OpenCode's native configuration directory.
- Use the same target for both website links. Independent discovery in an isolated home with OpenCode 1.19.5 returned one entry per name. Existing local or company-managed registrations remain untouched.
- Bind the release to reviewed file digests. Reject unplanned files, links inside the payload, insecure paths, ownership drift and conflicting registrations before publishing links.
- Use a host lock and a durable private receipt. Create links with exclusive semantics. Resume partial publication or roll back only links to the recorded release. Recheck the release and every destination before removing any link.

## Verification

Test clean provisioning, a repeat run, concurrent ownership conflicts, interrupted publication, missing and changed files, symlink substitution and rollback. Inspect fresh client inventories separately. A successful local check does not prove that a sandbox or an individual Paperclip agent saw the skill.

## References

- [OpenCode skill discovery](https://opencode.ai/docs/skills/)
- [Published theme.tools guide](https://theme.tools/skills/theme-tools/SKILL.md)
- [OpenSpec](https://github.com/Fission-AI/OpenSpec)
## Interruption during receipt creation

The first independent review identified a crash window before the receipt was complete. Stage a private file, flush its bytes, publish a hard link without replacing any existing path and flush the directory before touching the first profile. After interrupted cleanup, recognize a second reference only when the private staging name and the receipt resolve to the same device and inode and the receipt contents still match. Ignore abandoned, unlinked temporary files.
