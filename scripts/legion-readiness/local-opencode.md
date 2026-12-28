# Local OpenCode on Legion

This launcher is for trusted local Paperclip runs on Legion. Keep it out of snapshots, remote agent homes and sandbox images. Keep the controller and database on loopback.

## Qualification

1. Run `bash scripts/legion-readiness/local-opencode.test.sh` with Bash, jq and GNU timeout. Verify the controller uses its local API and its installed OpenCode model list includes `litellm/paperclip/auto`.
2. Use a current protected worker profile after authenticating its source and digest. Keep all its MCP entries disabled, the exact spend plugin, its approved small model, and either the existing default tool policy or the existing deny policy. Set only the reviewed model names and the `{env:LITELLM_API_KEY}` reference. Changes to the plugin digest require a separate review.
3. Stage on Legion as ubuntu under `~/.local/share/paperclip/local-opencode/<company UUID>/<agent UUID>/`. Use the following sequence inside a fresh private directory under that parent. Require the parent to resolve to the expected physical path, to be private and owned by the controller.
4. Compare the source digest to the reviewed commit. Reject symlinks, active work, unreviewed profiles, pending commands, missing broker access and unavailable provider credit.

```bash
umask 077
install -m 700 "$VERIFIED_SOURCE" launch
jq -S '.provider.litellm.options.baseURL = "https://llm.megabyte.space/v1"' "$REVIEWED_PROFILE" >profile.json
chmod 600 profile.json
pin=$(cat launch profile.json | sha256sum | cut -c1-64)
target="$(dirname "$PWD")/$pin"
[[ ! -e $target && ! -L $target ]] || exit 1
mv -T --no-clobber "$PWD" "$target"
"$target/launch" --preflight
```

## Activation and rollback

- Verify the owner, local environment ID, current revision, effective workspace, run history and holds. Preflight reads no key and performs no inference.
- Through the authorized board, replace the adapter configuration at its expected revision. Preserve managed instructions, timeouts, model and permission flags. Point the command at the verified release. Remove the inline binding. Select the controller's active Local environment.
- Read back both the board response and a value-free database count. Wait for Paperclip to dispatch and verify its native run, ledger and inference evidence. A successful model listing alone is insufficient.
- Stop promotion on any drift or pending work. Honor board holds. Pause a failing pilot through the normal lifecycle, return to a known reference-only launcher and recheck before resume. Do not copy a masked board value or replay an inline revision. Never expose the controller credential to remote workers.
- The protected resolver may use its configured Infisical identity or its existing protected local fallback. A successful read alone cannot attest which path resolved. Restrict recovery of older configuration revisions and coordinate rotation with the service owner.

At 03:27 UTC on 28 December the deny-policy pilot passed on the controller, rejected a missing identity and listed the two Paperclip models and DeepSeek Flash. Activation and deployment evidence belong to the Paperclip issue.
