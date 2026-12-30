# Hourly reviewed configuration snapshots

Offline-tested candidate only. No scheduled jobs or remote repos were changed.
The legacy git-sync and machine-dr scripts can send raw logs. This helper sends empty status requests and uses GitHub's contents API for a single file. It never stages local changes.

## Enrollment

- Confirm hostname, active role, GitHub owner, private repository and Healthchecks project independently. Check existing timers and avoid duplicate schedules.
- The registry allows macos, legion, omen, zen, proxmox, coolify, pbs, opnsense and haos. Each maps to its own private <id>.megabyte.space repository.
- On appliances use a supported scheduler or dedicated recovery runner with verified per-host sanitized exports. Never install packages on an appliance without confirming platform support.
- Use Python 3.9+, gh and a dedicated account with write access only to the intended private repository. Initialize snapshots/reviewed-config.json with an empty JSON object on its default branch.
- Create a dedicated hourly check with 15 minutes of grace. Store its full ping URL only in an owner-only 0600 local JSON file outside Git. Use a private parent directory.
- Include host (registry slug), hostname (exact socket.gethostname()), owner (heymegabyte or ProfessorManhattan), ping and approved (map of absolute canonical file paths to reviewed SHA-256 hex digests).
- Review every file as public-safe before approving. Never automatically refresh the digests. Changed files fail until reviewed. The text filter alone cannot detect arbitrary credentials.
- Keep account data, databases, keys, personal data and other mutable material in separately tested encrypted backups. Never include the enrollment file itself.
- Run manually as the scheduled user, then check the private Git blob and Healthchecks event. Verify a second run leaves the commit unchanged. Test a changed fixture against an isolated check.
- Run `python3 -I scripts/host_snapshot.py /etc/host-snapshot/zen.json --expected-host zen` with the enrolled host ID substituted twice. Writes require GitHub commit and blob acknowledgement, exact revision readback and current branch content verification.

## Render schedules offline

Run `python3 -I scripts/host_snapshot.py --render zen` with the target ID. This prints deterministic JSON mapping filenames to contents. It installs nothing and reads no credentials.

- Verify Python, gh, PATH, account ownership and absolute paths first. Keep the config in /etc/host-snapshot/<id>.json and the helper in /opt/install.doctor/scripts/. Preserve existing jobs.
- For Linux use both matching files as user units under the dedicated account. Check them with systemd-analyze verify on the target. Verify the user manager survives logout before relying on it.
- For macos use the plist as a LaunchAgent only after validating it with plutil. Account logout or sleep can delay checks.
- For opnsense and haos the cron line runs on a dedicated recovery runner. Set hostname to the runner's actual hostname. Verify upstream export identity and freshness separately. The helper verifies only approved export contents.
- Publish a schedule only after a successful enrollment rehearsal. Check for an existing job first. Replace a matching managed schedule only when its content differs. Never append duplicates.

- Verify two scheduled runs and rehearse restoration by decoding the JSON into a disposable directory, comparing approved hashes and validating service configs without activating them.
- A missing token, broken scheduler or unreadable enrollment may prevent failure pings. Monitor missed deadlines independently. Remove only this schedule to roll back.

## Offline checks

Run `python3 -m unittest discover -s scripts -p test_host_snapshot.py`. These checks use temporary files and fake transport.
