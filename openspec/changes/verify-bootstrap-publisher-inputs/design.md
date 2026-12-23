# Check the files handed to each protected job

**Architect:** Codex

**Architect Role:** assigned

The CLI statically imports both publication modules. The desktop implementation imports the shared TypeScript policy. The copied directory needs both modules even for legacy commands. Keep the [Node 24 module layout](https://nodejs.org/docs/latest-v24.x/api/typescript.html) used by the continuity job. Require a clean destination, use an explicit file list and load the staged CLI after the locked dependency install. Importing the CLI does not invoke its main function.

Resolve the signer from schema 2 at the legacy product only. Require the pinned origin and namespace. Refuse empty, malformed, missing or unrelated entries. Use synthetic strings in isolated tests. Leave key enrollment to the authorized custodian. Preserve the separate pinned renewal script, original signature verification and environment restrictions.

Revert the assembly change as one unit if a job cannot load the CLI. Keep publication on hold pending separate approval and signed channel evidence. Never write a channel pointer by hand.

Independent review found five consuming jobs using the runner default for a TypeScript dependency. Set up the same pinned Node version with package manager caching disabled. Check the downloaded CLI in each of those jobs before the existing Infisical step. Neither signer receives a runtime or executes repository code. Preserve the original permissions. The reviewed [setup action definition](https://github.com/actions/setup-node/blob/949feb2413d6458794dcd2491c4babbbce0c15c1/action.yml) has SHA-256 84cd55863dbadfb83ed786c0bb4336553c2f4ceb52e102fccec01848f1977387.

## Verification on December 23

Run `bash scripts/test-bootstrap-release-workflow.sh`, `bash openspec/changes/verify-bootstrap-publisher-inputs/verify.sh` and `bash openspec/changes/verify-bootstrap-signer-pins/verify.sh`. The three assembly checks and five consumer checks failed before their respective fixes. All 70 checks then passed. Seventeen bad input cases and ten earlier pin changes were rejected. ShellCheck passed on both new scripts. The workflow suite retained seven existing SC2016 notices. All three YAML files passed actionlint.

On an isolated Mac checkout with Node 24.22.2, use the fixture in verify.sh in place of the trust file, create the empty .release-work directory and supply SIGNER_ID=unit. Preload the npm cache with the locked public dependencies using the same install flags. Run only the three assembly shell blocks with network access denied and npm offline. Use the workflow digest for the renewal script. Do not run a signer or retrieve secrets. All three installed 72 packages and loaded the CLI. Removing either additional file broke the import in every copy and restoring it recovered all six. Copy each result to a clean directory under its download name. All five consumer import commands passed, failed without release-policy.ts and passed again after restoration.

These checks cover assembly and imports. They do not exercise protected jobs, remote artifact transfer, signing or publication. No enrollment, permission change, branch change or activation is part of this repair. The installer still needs authorized key enrollment and a valid stable release.

## Unsigned launcher

The detached tool directory is only used after building the unsigned inventory. The renderer imports the bootstrap module from the control-plane source tree and needs its own locked runtime dependencies earlier. A cold offline checkout reproduced a missing Zod module. Install production dependencies with lifecycle scripts disabled before the unsigned build. Keep the later separate install in the tool directory and preserve the signer isolation boundary.

The new order test failed while the previous 70 checks passed. It passed after the install moved ahead of rendering, with all 71 checks green. On a clean checkout with an isolated cache, that command installed 72 packages and the offline publisher suite passed 39 checks on the native Mac toolchain. Twelve publication and R2 adapter checks passed against the copied modules with fake storage. The Mac rehearsal with GNU date first on PATH hit a distinct renewal portability problem. No production credentials were used.
