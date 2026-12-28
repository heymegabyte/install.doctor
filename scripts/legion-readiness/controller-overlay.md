# Legion Paperclip release mounts

This launcher is for the existing user service only. It keeps the installed services, WARP resolver, SSH policy, broker and fallback launch file intact. The command-line interface of the standalone launcher is unchanged.

## Before promotion

- Require a reviewed fast-forward of the installation code and of the pinned application build from `heymegabyte/swarml.ink/scripts/ceo-dispatch`. Compare the tested commits with the actual tips. Confirm the original launcher and both package files match the hashes in `controller-overlay.sh`. Inspect status, owners, active jobs, pending writes, backups, provider holds and the prior service configuration. Keep rollback evidence outside Git.
- Run `test-controller-launch.sh` and `test-controller-overlay.sh` as the regular account. The Linux test requires bubblewrap, Bash, coreutils, OpenSSL and findmnt. Its disposable namespace covers read-only content, changed files, links, ownership, invalid invocations and withdrawal. Confirm the original direct preflight.
- On Legion, create a fresh private directory with mode 0700 at `~/.local/share/paperclip-cutover/releases/ceo-${I:0:12}-${R:0:12}`. I and R are the complete lowercase SHA-256 digests of the approved issues.js and routines.js respectively. Copy the two application files at mode 0400 and both reviewed shell files at mode 0700. Check every byte against independently recorded digests. Refuse any occupied path with different content.
- Execute the absolute path `"$release/controller-overlay.sh" --check "$I" "$R"` twice. The wrapper starts no service in this mode. The selected launch path rechecks the final mounted bytes and read-only flags after the last copy and before running the original command. Check that both original package hashes remain unchanged.

## Activate once

1. Check the authenticated instance drain and upgrade status across all companies. Confirm no existing hold and no conflicting owner. Use the built-in task drain with purpose `idle` and a short explicit TTL, retaining the returned ownership identifier privately. Never replace another drain. Confirm zero live runs, zero pending wakes, no in-flight deliveries or backups and zero running database rows just before restart. An idle drain itself makes the upgrade ready flag false. Reject any discrepancy, expired lease or truncated report.
2. While idle, install only a new user drop-in for `paperclipai.service`. Preserve both prior drop-ins. Use an empty `ExecStart=` followed by an `ExecStart=` selecting the exact absolute reviewed wrapper with `--run`, I and R. Verify the merged unit, reload the user manager and restart this single unit once. Do not run the wrapper manually in run mode. A restart clears the process-local drain. If it persists, release only the exact owned drain using its ownership identifier.
3. Confirm the sole service, loopback health, Access, controller version, both in-process file hashes and read-only mount flags. Confirm unchanged host files and normal admissions. Inspect actual scheduled runs, ownership, checkout behavior, retry progression and completed outcomes for at least two ticks before notifying the responsible SRE.

## Reversal

On a failed preflight leave the active unit intact. If activation fails, verify the new drop-in still matches its recorded hash. Recheck for active jobs and obtain a new idle window if the service accepted work. Remove only the verified new drop-in, reload the user manager and restart the same unit with its prior launch path. Compare both original files and user configuration with the saved evidence. Verify health, admissions, public Access and the next scheduled run. Preserve the failure and rollback receipts. Never edit the installed package.

[Bubblewrap](https://manpages.ubuntu.com/manpages/resolute/man1/bwrap.1.html) copies the two pinned descriptors into read-only mounts. [systemd service semantics](https://man7.org/linux/man-pages/man5/systemd.service.5.html) define start command replacement and the restart contract. The task-drain contract here is specific to Paperclip 2026.1207.0.
