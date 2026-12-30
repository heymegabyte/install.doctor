# Provisioning integration decisions

The starting point is main at `f509f8d5`. A branch tip in this record identifies the history considered for integration, including patches already represented by a squash or a later revision.

Of the 69 original remote branches besides main, 62 tips are included. Seven were already ancestors, and 55 have explicit merge parentage. The protected release branch stays available even though its source is integrated.

The pre-existing ancestors are `12_1file` (`535da4d1`), `18_netdata_alerts` (`233589fa`), `24_gitlab_runner` (`1c5fb0a3`), `alpha` (`7d57cb4c`), `beta` (`7d57cb4c`), `next` (`7d57cb4c`), `synchronize` (`9bc59a0e`).

## Protected release history

- `master` at `7e9df6c6` contributes the provisioning, package reporting, backup, network and recovery updates. Of 59 conflicting paths, 37 match earlier versions on main byte-for-byte. Keep the later revisions for those paths.
- Combine the cache routing and system service changes with the current local proxy identity checks, asynchronous Cargo cache and credential boundary. Preserve the stricter package checks and machine-bound identity controls on main.
- Keep production workflow admission and release identity binding on master. Changing these controls needs a separate verified rollout. Keep the protected branch available to existing consumers.
- The installer passed 660 checks with 12 platform skips. All 249 aid-core checks, the control plane suites, proxy checks, ten host fixtures and five release suites passed. These checks used synthetic data and dry runs. No host or production deployment was performed.

## Provisioning and service corrections

- #210 `fix/alert-hygiene-postfix-disk` (`f3ebcad6`) — The disk and Postfix templates match the local correction at bf44a08d. The Netdata fail-closed fixture passes.
- #58 `28_glusterfs` (`9b734b37`) — Integrate the Linux-only, opt-in SRV hook and its synthetic tests. Hosts using the provisioning engine, existing pool members and default installs skip the hook.
- #197 `fix/meg-1264-cua-harness-registration` (`6aea0042`) — The hook and its test are byte-identical to 1fc601c4. Keep subsequent desktop ownership, pinned install, GNOME and signed startup checks. The Cua fixture passed again.
- #207 `fix/meg-45-sftpgo-render` (`f7740fa6`) — Restore the KMS key and escape credential and host values. A real Chezmoi fixture covers quoted strings, newlines, backslashes and both Qubes and normal DNS names.
- #122 `80_sftpgo` (`dc431003`) — The plugin already has a catalog entry. Document the required binary alongside the JumpCloud fields from #207. Keep the shared branding at 5a0bf9e9 used by both SFTPGo views. The legacy banner and Cloudflare tunnel diffs only added final newlines.
- #198 `fix/meg-1263-private-npm-routing` (`879c60d5`) — Combine both name lists with the existing authenticated hosted-only path. Keep stronger redirect, scope, credential and cache checks. All 29 proxy tests pass including a legacy percent-encoded request.

## Accepted patches and historical source

- #42 `17_profile_backups` (`ee35d513`) — Merged at 5659eae9. 12 of 13 path versions match the accepted tree or source history. The remaining edits match the accepted patch.
- `1_neovim` (`6937b203`) — All 4 changed file versions already appear on main at de64c748. Keep the newer revisions.
- #63 `23_script_envchain` (`8cb2a46e`) — Merged at c6110fbf. 1 of 2 path versions match the accepted tree or source history. The remaining edits match the accepted patch.
- #60 `30_android_sdk` (`f0bb8d18`) — Merged at 2de71965. 1 of 1 path versions match the accepted tree or source history.
- #61 `32_gitomatic` (`8c94e13b`) — Merged at 836af2b9. 4 of 5 path versions match the accepted tree or source history. The remaining edits match the accepted patch.
- `3_coc_extensions` (`ba99494e`) — All 4 changed file versions already appear on main at 5eb80fab. Keep the newer revisions.
- #71 `45_netdata_plugins` (`4a3ab3d8`) — Merged at b2311d02. 1 of 3 path versions match the accepted tree or source history. The remaining edits match the accepted patch.
- #74 `56_kasmvnc` (`6c78fb59`) — Merged at ea2945b5. 1 of 2 path versions match the accepted tree or source history. The remaining edits match the accepted patch.
- #102 `66_g-thub_copilot` (`8eed5fa0`) — Merged at 577b6313. 1 of 1 path versions match the accepted tree or source history.
- #72 `69_vim_nvim` (`b32ef750`) — Merged at b9fe28a9. 3 of 4 path versions match the accepted tree or source history. The remaining edits match the accepted patch.
- #167 `claude/improve-docs-add-timeouts-nq6eE` (`a232193b`) — Merged at 1afbfd2c. 77 of 77 path versions match the accepted tree or source history.
- #84 `codespace-professormanhattan-probable-space-j7w9p95v9gq2p9vp` (`5b9edae0`) — Merged at 913d9ed5. 17 of 19 path versions match the accepted tree or source history. The remaining edits match the accepted patch or the current WAZUH_MANAGER export and wazuh-agent service.
- #83 `codespace-professormanhattan-turbo-palm-tree-vr7wjwv9pxg3xxwr` (`b895c949`) — Merged at b4cbb2b4. 3 of 3 path versions match the accepted tree or source history.
- #201 `paperclip/reject-html-npm-artifacts` (`a15eca5d`) — Merged at 75b3935b. 2 of 2 path versions match the accepted tree or source history.
- `rewrite-temp` (`0fdb5815`) — All 5 changed file versions already appear on main at 0930f712, f7979fa5. Keep the newer revisions.
- #202 `nexus-edge-registry-integration` (`1970beb1`) — Combine the Nexus scope patch with the registry edge in local 324a5445. Use literal token references and respect existing scope overrides. Tested fresh, repeated and no-credential rendering.
- #203 `nexus-format-groups` (`ee6fb6f6`) — Use the Go and RubyGems groups in the local adapter. Keep Go on the managed fallback path. The selected cache hook creates fresh Ruby and R profiles without replacing existing ones. Local fixtures and all 29 proxy checks passed.
- #137 `134_dynamic_gl_runner_token` (`092e8675`) — The current opt-in hook already mints a scoped token without putting the access token on argv. Retain the group ID input and legacy token documentation. The permission assertion now understands BSD and GNU stat. All eleven offline cases pass.

## Image history

Validated 243 smaller PNGs against their exact input versions and pixel dimensions. Together they save 5,513,175 bytes. The changed image blobs match the selected source tips.

- #200 `create-pull-request/patch-1796070132` (`75c86fd1`) — Apply 163 smaller PNGs on unchanged input files, saving 5,475,581 bytes with matching dimensions. Keep the uncompressed alternate blog image because the generated version adds visible dithering.
- #196 `create-pull-request/patch-1795752814` (`532cfc6d`) — 158 variants have a newer compression from #200. Keep the uncompressed alternate blog image because the generated version adds visible dithering.
- #177 `create-pull-request/patch-1793919961` (`a2f64da8`) — 158 variants have a newer compression from #200. Keep 1 subsequent removals or replacements. Keep the uncompressed alternate blog image because the generated version adds visible dithering.
- #176 `create-pull-request/patch-1793917965` (`4a30caf6`) — 158 variants have a newer compression from #200. Keep 1 subsequent removals or replacements. Keep the uncompressed alternate blog image because the generated version adds visible dithering.
- #175 `create-pull-request/patch-1793909989` (`165ecba3`) — 158 variants have a newer compression from #200. Keep 14 subsequent removals or replacements. Keep the uncompressed alternate blog image because the generated version adds visible dithering.
- #170 `create-pull-request/patch-1776740599` (`dc58c524`) — Apply 80 smaller PNGs on unchanged input files, saving 37,594 bytes with matching dimensions. 158 variants have a newer compression from #200. Keep 21 subsequent removals or replacements. Keep the uncompressed alternate blog image because the generated version adds visible dithering.

## Legacy provisioning paths

- #120 `106_idea_plugin_err` (`a0808698`) — 0e8d9756 manually integrated the IDEA shortcut. 37f9beef later removed the old link. The current catalog uses the Community package and no longer loads the former Pieces plugin list.
- #132 `114_rkhunter_err` (`f58b9268`) — 637a3e59 incorporated the update manually. The current post-rkhunter hook applies WEB_CMD on Linux and resolves the installed Homebrew prefix without pinning a Cellar version.
- #135 `123_127_vim_nvim` (`f46398df`) — 53ad59c8 installs the same pinned plugins for both editors. The older draft only deletes two npm files and changes whitespace in the catalog. The current npm initializer contains no bootstrap calls. All seven editor checks passed.
- #133 `125_clamav_mac` (`be6858a5`) — The scan and update plists now live under home/Library/LaunchDaemons and use the centrally managed ClamAV configuration. Retain both current daemon definitions and the Homebrew symlinks.
- `22_samba_mac` (`32eaaa6d`) — The current post-samba hook uses quoted share paths and explicit guest and read settings for private, public and user shares. Avoid the obsolete system launchctl load command.
- #50 `23_envchain` (`8d9a978b`) — The accepted importer from #63 is now the post-envchain hook. It enumerates the secret directory and handles the default namespace, replacing the older generated per-key shell commands.
- #52 `25_wazuh_join` (`dc2f5e3c`) — 9bf7c0a2 moved enrollment to the post-install hook. The active WAZUH_MANAGER export and service entry remain. Preserve the subsequent signed desired-state and secret descriptor requirements in post-wazuh.
- #70 `38_github-runner` (`219640c7`) — The active post-github-runners hook explicitly rejects the former token and unowned cleanup flow until typed enrollment is available. All seven fail-closed cases passed.
- #65 `46_47_dotfiles_in_home` (`e440cfe3`) — The active ZSH_COMPDUMP export, parent directory creation and completion cache path use the requested XDG_CACHE_HOME fallback under .cache/zsh.
- #64 `49_nvim_error` (`9724be0f`) — The old Flatpak symlink and appended init workaround has been replaced by 53ad59c8. The Vim and Neovim installer uses immutable archives. All seven editor cases passed.
- `5_endlessh` (`d85c61a1`) — 102346ce accepted the old Endlessh setup under the universal hook. ee92f303 moved that implementation into the catalog. Retain the catalog path and omit obsolete direct edits to the vendor unit.
- #75 `68_system_mails` (`55f9da66`) — The active post-postfix hook resolves PRIMARY_EMAIL, configures root forwarding and regenerates the aliases database. The old unconditional sed command would overwrite the managed configuration.
- #104 `78_79_vim_nvim_err` (`baeebe9d`) — 2f1c785c moves Vim history to XDG state and keeps the editor startup checks. The old CoC configuration path is obsolete after plugin pruning. All seven editor cases passed.
- `7_samba` (`e90562d1`) — 8e74e721 merged Samba support. Six file versions have exact historical matches. Current host data resolves SAMBA_NETBIOS_NAME and SAMBA_WORKGROUP and uses the portable WORKGROUP default.
- #124 `87_blocky` (`a661aad9`) — 81e774dc integrated the service and DNS configuration, now under the system tree with a Homebrew link. Retain the Netdata fail-closed rule for unmanaged collector mutations.
- #184 `MEG-96-vagrant-setup-link-dead` (`b54ae01b`) — 2bf5eaa7 and b9ce43cb removed the dead redirects and references. The retirement check passed, including existing host cleanup and retained hypervisors.
- #165 `openhands-fix-issue-159` (`ceeb0ee9`) — adc6bfff and afaba3d1 installed the reviewed Git, Docker and system examples under the local cheats directory. The proposed repository URLs are not filesystem paths.

## Local checkout

- Ported the optional MCP adapter from local `6b1db13b`. The four read-only tools and their checks are isolated in `packages/control-plane/adapters/public-mcp`. The adapter uses a peer dependency without adding the private archive or changing any Worker route. Its tests compare the reported inventory to the repository.
- Thirteen cases and strict type checking passed against an isolated copy of the original 0.2.0 package. Registry access was unavailable. Publishing or activating an endpoint remains a separate release decision.
- `09f9c08e` and `3612c6a8` are patch-equivalent to release changes `2e1c83f9` and `7e9df6c6`. Their Netdata updates are included through the protected history.
- The existing local checkout at `78fc9b27` remains separate. Ported the desktop guide, credential separation notes, environment diagnostics, theme.tools verification and cache restart regression. Kept local machine identifiers, the unpublished workspace snapshot and changes to live admission out of the merged ancestry.

## Additional reviewed changes

- `fix-typos-and-permissions` (`d8fdf220`) — Preserve 65 active executable scripts with matching interpreters. Keep retired files absent, skip non-executable modules, preserve Node 24 and pinned workflows, and omit the unrelated write-enabled resolver. The macOS setting script exits before system changes without an explicit selection.
- #206 `fix/meg-83-clamav-smtp` (`613300fd`) — The previous detector already used SendGrid. Move its SMTP configuration outside the rendered tree, reject unsafe permissions and preserve the local root mailbox until configured. Detection, update and quarantine fixtures use a fake transport.
- #131 `129_app_settings_backp` (`c8651564`) — The app data variables from 1bb64483 replaced package-specific link instructions. Carry over the native profile as a fallback without rewriting existing user data or changing the preferred Flatpak profile.
- #168 `emdash/tiny-mice-flash-3wb` (`542bfa2d`) — f6fee84c and 701af363 supersede the old scripts. The current launcher verifies the runner. Provisioning writes to a log instead of teeing to a terminal, defaults headless machines to NO_RESTART, and checks each cleanup process. Headless mode and sudo lifecycle fixtures passed. Keep the current gated CI and avoid unscoped QEMU termination.
- #136 `ubuntu_fixes` (`f6eb889f`) — Installation no longer uses the old package executable, docker context or runsc download. The current launcher already corrects the Glow description. Use scoped runner registration and selected certificate effects, avoiding the earlier direct package install and global CA append. Both WARP boundary suites passed.
- `backup-pre-reformat-20260517` (`8732e00c`) — Protect the backup’s local environment and Compose file patterns from accidental commits. Keep the current provisioning guidance and omit the empty setup lifecycle and automatic handling of key files.
- `openhands-fix-issue-161` (`74785523`) — The 14,819-byte restic-web.tar.gz contains an HTML landing page, no gzip archive or application code. The Backrest catalog entry and hook already provide the GUI. Verified the disabled hook and the Restic writer controls.

## Separate branches requiring further work

- `26_elasticagent` (`2dfb30a3`) — The older Elastic enrollment installer supplies the enrollment token on the process command line.
- `29_etcd` (`fa3b21e5`) — The proposed etcd bootstrap starts a foreground server with unauthenticated HTTP client and peer listeners. Keep cluster enrollment outside unattended provisioning.
- `claude/grants-cloudflare-build-guide-jMkmJ` (`12db9e46`) — This unrelated grants application guide lists production resource identifiers. The owning project should decide whether to publish its environment details.
- `dependabot/github_actions/github-actions-3319c02d10` (`95d98bf0`) — The Actions update changes pinned dependencies for the protected bootstrap, control plane and desktop release workflows. Preserve the release pins pending qualification.
- `dependabot/npm_and_yarn/packages/aid-core/workspace-npm-947cda9303` (`36cb446d`) — The workspace update conflicts with current aid-core manifests. TypeScript 7.1.2 is outside the installed typescript-eslint 8.74.0 peer range (>=4.8.4 and <6.1.0), and the update also changes Hono to version 5.
- `dependabot/npm_and_yarn/site/site-npm-6875c9ae95` (`6c42d652`) — The proposed site update fails type checking with the removed TypeScript 7 configuration options. After a temporary migration to bundler resolution and relative alias paths, 205 diagnostics remain. The unmodified site passes the same no-emit check.
- `fix/meg-20-elastic-agent-enrollment` (`14aa6586`) — The replacement Elastic enrollment hook also supplies the token on the command line, opts in by default, and can force enrollment. It needs a separate credential-safe implementation.
