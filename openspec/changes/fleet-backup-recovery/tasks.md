# Tasks

- [x] Record proposal, design, safety boundaries, and acceptance semantics.
- [x] Add strict fleet-protection policy, plan, and observed-evidence contracts with focused tests.
- [x] Add portable read-only host/ZFS assessment and redaction tests.
- [x] Require the generated Restic writer to read an initialized repository and preview retention without deleting history.
- [ ] Add atomic configuration renderers and one-scheduler detection for Sanoid, scrub, Syncoid, Restic/PBS, and Alloy.
- [ ] Make Infisical authoritative behind `get-secret`; bind project/environment/path/action scope in desired state and prove permitted reads plus denied cross-host, cross-environment, administrative, recovery-root, and caller-supplied-scope access without exposing values. (Fail-closed resolver implemented; live allow/deny matrix pending.)
- [ ] Inventory every pre-network/offline secret dependency; eliminate routine age/SOPS storage; implement only approved machine-scoped local bootstrap exceptions with protected permissions, explicit expiry/revocation behavior, and tests proving they cannot become a general fallback.
- [ ] Add the minimal independently stored encrypted recovery package and isolated unlock drill. Keep age, if selected, confined to the recovery envelope; preserve historical keys until their restore points expire or are re-keyed.
- [ ] Add structured protection events, metrics, dashboard bindings, alerts, and Loki query proof.
- [ ] Run disposable restore drills, canary rollout, idempotency checks, and configuration rollback.
- [ ] Repair Zen only after verified independent backup, exact affected-object recovery source, replacement-device decision, and maintenance authorization.
- [ ] Complete the requirement-to-file-to-host-to-verification ledger and archive only after all evidence exists.

## Approved Infisical program (append-only)

No item below is complete until its manifest, implementation, allowed/denied tests, and runtime evidence are linked in the requirement-to-file-to-host-to-verification ledger.

### Wave I — authority, identities, and immutable scope

- [ ] I01 One independently revocable Infisical identity per workload—not per host or fleet.
- [ ] I02 Prefer OIDC or platform-native authentication; reserve Universal Auth for runtimes lacking federation.
- [ ] I03 Create a versioned manifest mapping workload → project → environment → fixed path → exact secret names.
- [ ] I04 Inject only explicit allowlisted variables, never recursively export a project or parent path.
- [ ] I05 Reject runtime overrides of project, environment, and path in production.
- [ ] I06 Separate bootstrap identity credentials from application secrets.
- [ ] I10 Detect additive permissions—narrow grants do not neutralize inherited broad roles.

### Wave II — credential lifecycle and federated automation

- [ ] I07 Use short-lived access tokens with deliberate TTL, maximum TTL, maximum uses, and trusted-IP policies.
- [ ] I08 Set finite Universal Auth client-secret lifetimes and expiration alerts.
- [ ] I09 Test urgent revocation by removing the issuing credential or identity; token revocation can have a cache window.
- [ ] I25 Use GitHub OIDC with repository/ref/environment claims rather than stored CI client secrets.
- [ ] I26 Reconcile Cloudflare/Vercel/platform bindings from Infisical so they do not become conflicting authorities.

### Wave III — bounded delivery and deployment admission

- [ ] I13 Make get-secret the single-secret portability interface everywhere.
- [ ] I14 Add a manifest-driven process launcher for services requiring multiple environment variables.
- [ ] I15 Scrub unrelated secret-shaped variables from child-process environments.
- [ ] I16 Prefer systemd credentials, orchestrator secret mounts, or native platform bindings over long-lived environment variables.
- [ ] I17 Treat rendered Agent templates as persistent secret material with atomic permissions and cleanup.
- [ ] I18 Do not treat Infisical Agent as an undocumented general-purpose offline cache.
- [ ] I19 Require an explicit threat model, expiry, and revocation policy for every local secret exception.
- [ ] I29 Block deployment when a referenced secret is absent, unauthorized, or mapped outside the workload manifest.

### Wave IV — independent recovery continuity

- [ ] I20 Keep age only as an independently held disaster-recovery envelope where necessary.
- [ ] I21 Preserve historical recovery keys until every retained backup using them expires or is re-keyed.

### Wave V — authorization proof, telemetry, leak prevention, and rotation

- [ ] I11 Add automated allowed and denied authorization tests for every workload.
- [ ] I12 Test denial across hosts, repositories, environments, parent paths, administration, and recovery roots.
- [ ] I22 Add metadata-only access telemetry: identity, workload, secret reference, action, and outcome.
- [ ] I23 Alert on unusual denied reads, parent-path attempts, authentication changes, and expiring credentials.
- [ ] I24 Add secret-leak checks covering logs, process listings, crash reports, recordings, and generated configuration.
- [ ] I27 Add automatic rotation drills proving consumers reload successfully before retiring the prior version.
- [ ] I28 Add a repository enrollment status dashboard: unenrolled, manifest missing, overbroad, verified, stale, or revoked.

### Wave VI — bounded deployment

- [ ] I30 Roll out in bounded batches: fixtures, one canary per runtime class, then the remaining estate with automatic rollback.

## Infisical acceptance evidence

- [ ] E01 Commit the schema-validated workload manifest and deterministic redacted plan; prove production ignores/rejects project, environment, and path overrides.
- [ ] E02 For every workload, link successful exact-name reads and failed cross-host, cross-repository, cross-environment, parent-path, administration, and recovery-root reads without secret values.
- [ ] E03 Record issuer, auth mode, claims, TTL/max TTL/max uses, client-secret expiry, trusted-IP rationale, inherited grants, and revocation latency for each identity.
- [ ] E04 Prove launchers contain only allowlisted delivery, scrub unrelated secret-shaped variables, use the strongest native delivery mechanism available, and clean persistent rendered templates atomically.
- [ ] E05 Prove CI uses claim-bound OIDC, platform bindings reconcile from references without becoming authorities, and invalid/missing/out-of-manifest references block deployment.
- [ ] E06 Query metadata-only access and alert events; attach leak-scan results for logs, process listings, crash reports, recordings, generated files, and repository history.
- [ ] E07 Complete rotation/reload, urgent-revocation, offline-recovery, and historical-key-retention drills before retiring old credentials or keys.
- [ ] E08 Publish per-repository enrollment states and fixture/canary/batch outcomes, including automatic configuration rollback evidence and honest blockers.

### November 28 Restic writer canary

The enrolled Ubuntu controller used the generated writer with automatic
initialization and prune before the canary. While its oneshot was idle,
the two command changes from `8c4109f8` were applied atomically to
`/usr/local/sbin/restic-host-backup`, preserving owner and mode. The
installed SHA-256 was
`ee5404cb8005c193b74cdb317bccb81745facf22b054f226c1c27ad1dd03c7df`.

A manual start through the existing systemd service completed with exit
0, saved snapshot `ed74c4ea`, printed a nine-snapshot retention
preview, and reported no errors in the integrity check. The timer
remained active. Its next automatic execution was due November 28 at
04:22:04 EST. Legion's explicitly external backup owner remained in
place; Proxmox has no generated timer. No other host was changed.

For rollback diagnosis, the previous revision is retained alongside
the writer with suffix `.pre-retention-guard-20261128`. It can prune
repository history. Keep the timer disabled if that revision must
be restored while diagnosing a regression.

The Ubuntu controller then resolved the exact canary snapshot
`ed74c4ea8f409efd095466a57ba980b820540905589b1d5256e1f91c12016fbf`
through its enrolled Restic repository. A read-only, deadline-bounded
dump into root-private runtime storage restored all 1,397 bytes of
`/etc/ufw/after.rules`. The restored file matched the live file byte
for byte. The sample and temporary directory were removed before the
SSH command returned success. This verifies configuration readability
for the manual canary generation. The timer invocation and independent
credential recovery require their own checks.

- [x] Add an enrolled repository identity check to the generated Restic writer.
  The root-owned backup environment can set `RESTIC_EXPECTED_REPOSITORY_ID`
  to the full Restic configuration ID. A local Restic fixture rejected
  a readable repository with the wrong ID before creating any snapshot.
  The correct ID allowed one backup. Existing enrollments can adopt
  this setting after independently identifying their repository.

- [ ] Enroll and verify the identity guard on a production canary and
  evaluate scheduled rollout on the remaining managed writers.

The Ubuntu production canary resolved the repository configuration only
after independently finding its previously restored full snapshot ID.
It pinned the full repository ID (prefix `2bc87603c012`) in the
root-managed systemd drop-in `65-repository-identity.conf`. Its
deployed writer requires the binding and had SHA-256
`57a71b9e5ffc12fa61882f21bd50825c4c7a7cd438f5b2e60299e585b8b82735`.
A wrong-ID run failed and the complete snapshot inventory was unchanged.
The existing systemd service then exited 0 with the enrolled binding,
saved `b75c216e`, and reported no integrity errors. The timer remained
active. Automatic execution and wider rollout are pending.

For rollback, while the service is idle, restore the writer with suffix
`.pre-repository-identity-20261128`, remove only the repository identity
drop-in, and reload systemd. The retained writer still previews retention.

The repository-pinned snapshot
`b75c216ec1a549ba4101c618b49529f4234f0da25ba484d647159a59c3f8f3ed`
also passed a read-only `restic restore --verify` for the complete
`/etc/ufw` scope. All contents matched the live directory. The
12 regular files matched recorded paths, modes and ownership.
The root-private runtime directory was removed before the
SSH command returned success.

### November 28 Omen retention guard rollout

Omen had an active scheduled Restic writer with the old initialization
and prune commands. The verified Ubuntu canary command changes were
applied atomically while Omen's service was idle, retaining owner and
mode. The installed SHA-256 is
`8bcf6c1dd0911eeeeddfc1c9942621bb974af920ec934ba2ee4aeb2cc4d339a9`.
The existing timer remained active and was due at 04:15:25 EST.
Read-only inspection of the enrolled repository identified the
preceding Omen snapshot
`2f858a7767627fbcf675e221c32bd2441c47243b0bd43a9929681d3a6d8feafa`
with eight roots. The snapshot is the baseline for the next
scheduled execution and restore test. Omen's PBS timer remained
active and outside this change.

The previous Restic writer is saved with suffix
`.pre-retention-guard-20261128`. Keep the timer disabled if the
old writer must be restored for diagnosis, since it can prune history.

Omen's preceding snapshot independently restored all 1,355 bytes of
`/etc/ufw/after.rules`, matching the live file. The enrolled repository
ID starts `69d41c148862`. The active writer now requires the full ID
through the systemd drop-in `65-repository-identity.conf`. A wrong-ID
fixture on Omen failed with the snapshot inventory unchanged. The
installed writer SHA-256 is
`2cc53c6b743bc92574b3ca94eeffc72ef2d1964deb781302cc1ed6f7c519d35f`.
The timer remained active after reload, with the recalculated next run
at 04:24:52 EST. No new backup was triggered by enrollment.

Rollback uses the prior writer with suffix
`.pre-repository-identity-20261128` and removal of only the identity
drop-in while the writer is idle, followed by a systemd reload.

Omen's writer now requires all eight roots from its verified baseline.
The installed preflight rejects unreadable, wrongly mounted or empty
roots before credential lookup and backup. It checks the seven system
roots against `rpool/ROOT/ubuntu_7047hx` and the Cloudflare
configuration directory against `rpool/USERDATA/home_77obhm`.
These are Omen's observed dataset identities.

The normal host and deployed `--verify-sources` checks passed. An
isolated mount namespace put an empty temporary filesystem on
`/etc/ufw`; the candidate failed at that root, and the real mount
remained unchanged. The installed SHA-256 is
`b1a9f54555cff400ddea8aa71b0e82d361d42098c874ea186032391c7d782b3c`.
The previous pinned writer is saved with suffix
`.pre-required-sources-20261128`. The next scheduled capture must
still exercise the checks with repository credentials.

Run `bash scripts/test-restic-writer-safety.sh` to repeat the generated
writer regression test. It renders the actual hook heredoc, redirects
paths into a disposable local repository, and verifies that a missing
repository and a mismatched identity cannot create snapshots. The
correct identity must add one snapshot while preserving both prior
snapshots. The fixture passed with the local Restic CLI.

### November 28 Ubuntu controller management path

The enrolled controller's successful SSH session terminated at its
managed user-level `agent-fleet-sshd.service` on TCP 2222. A metadata-only
journal query found 246 recent `sshd` records from that unit. The existing
CrowdSec acquisition filter targets the absent system `ssh.service`
instead. Its `auth.log` acquisition reported zero parsed lines in the
same observation. The firewall bouncer was active, so the gap is SSH
event acquisition.

- [ ] Validate a narrowly scoped acquisition for the actual managed
  SSH unit. Prove original-peer attribution on the management path and
  exercise parsing and blocking without banning a shared proxy or
  interrupting management. Arm a local rollback before activating the
  policy. Keep one ban owner.

The installed CrowdSec binary accepted the candidate
`_SYSTEMD_USER_UNIT=agent-fleet-sshd.service` filter in a private mount
namespace. That filter plus `SYSLOG_IDENTIFIER=sshd` returned recent
journal records. After cleanup, the production acquisition still
contained the previous system-unit filter and both CrowdSec services
were active.

The installed parser classified a synthetic outside address as an SSH
authentication failure eligible for brute-force scenarios. It classified
the equivalent loopback event as whitelisted. Neither record entered
production acquisition. Live activation still requires independent
management access and proof that the active WARP or Tunnel path does
not attribute unrelated clients to a shared ban target.

[CrowdSec journald acquisition](https://docs.crowdsec.net/docs/log_processor/data_sources/journald/)

The Ubuntu controller now acquires the actual user SSH unit. Before
activation, fresh known-host checks verified the private route and
the independently forced Cloudflare Access fallback. OpenSSH saw a
private peer on the first path and loopback on the fallback. The
installed parser whitelisted the observed private peer and the
loopback fixture. Access therefore does not provide an original
Internet client address to this host-level ban path.

After syntax validation, the acquisition file was atomically replaced
and CrowdSec reloaded with a five-minute host-local rollback armed.
Both SSH routes succeeded again and acquisition metrics showed 32
lines read from the corrected unit. Those observed lines were
unparsed. The prior synthetic parser checks establish classification
for the authentication failure fixture. The timer was canceled only
after the path and service checks passed. UFW and the bouncer stayed
active. The installed acquisition SHA-256 is
`83fcdd9a2ea9dfc9f1ebe0d4cb84660200447f425541e69ad80b00d22cfdbdc3`.

The prior file is retained as
`/etc/crowdsec/acquis.yaml.pre-agent-fleet-sshd-20261128`.
Use atomic replacement and `systemctl reload crowdsec.service` to
restore it. A live classification and packet-drop canary remain open.

A single live authentication canary offered a disposable unknown
public key via the verified private route with host-key validation
enabled. SSH rejected it. The managed user unit logged two matching
authentication records, and CrowdSec's corrected acquisition showed
two parsed and whitelisted lines. The management peer had no decision,
a fresh authorized SSH connection succeeded, and UFW and both CrowdSec
services stayed active. The disposable key was removed. This proves
live acquisition and classification for the allowlisted route. It
does not exercise packet dropping on an external source or original
client attribution through the Cloudflare Access fallback.

A separate two-minute CrowdSec decision for documentation address
`192.0.2.174` appeared in the live Ubuntu controller nftables table
and disappeared after deletion by exact decision ID. The enrolled
SSH route and UFW remained active. A disposable veth namespace
packet-path fixture could not reach its host-side peer even before
a decision was created, so it supplied no valid packet-drop
comparison. Its interface and namespace were removed. The table
propagation test is verified; positive-control packet acceptance
and subsequent denial remain open.

### Guarded scheduled capture and restore

On November 28 at 04:24:45 EST the Ubuntu controller timer wrote
`9ff0e3d9c373e53795adf1413d1634f2ab8ddf4d7c51cbc79db8cee9a889cbbf`.
At 04:24:54 EST Omen's timer wrote
`8c9b057eed043eaae49f7433484ea950d773963873a2d8e9b967d1f2df7e938b`.
Both systemd services exited 0 and Restic reported no integrity
errors. A read-only dump of `/etc/ufw/after.rules` from each exact
generation matched the live bytes (1,397 on Ubuntu and 1,355 on Omen).
The earlier independently tested snapshots `b75c216e` and
`2f858a77` remained in their respective inventories. Both drills
removed their private temporary directories.

These two timer invocations verify repository identity enforcement,
retention preview and scheduled capture on the two enrolled hosts.
Omen additionally exercised its required-source mount check.
The historical systemd descriptions still say Prune; execution used
the confirmed preview-only writers. Other fleet hosts and independent
credential recovery remain open.

## Sanoid provisioning canary

- [x] Preserve existing Sanoid policy and detect known competing systemd snapshot timers in the workstation hook. Install Doctor revision `3a0408b6` passed the existing-policy, competing-timer, and failed-introspection fixtures.
- [x] Verify the Sanoid guard on Legion. On November 28 the live read-only branch preserved the existing configuration checksum and timer state. Separate Linux fixtures verified that a concurrently created policy survives, staging is cleaned up, and a fresh install prepares the policy and capacity guard before requesting timer activation.
- [ ] Extend live ownership checks across configured scheduler types and verify full workstation reprovisioning against a fresh canary.
- [x] Fail closed on missing or malformed ZFS capacity. Install Doctor revision `42c206be` passed threshold and unavailable-data fixtures. Legion deployed the guard as a Sanoid preflight and verified both a systemd denial fixture and a successful scheduled invocation. Deployment, invocation IDs, and rollback are recorded in [Legion's recovery runbook](https://github.com/heymegabyte/legion.megabyte.space/blob/687cd94/BACKUP-RECOVERY.md).

### Plain receive key availability

A November 28 Proxmox fixture used an unencrypted disposable source and
an AES-256-GCM receiver with an ephemeral key. The plain incremental
receive failed while the receiver's inherited key was unloaded and
created no target snapshot. With the key loaded, the exact incremental
stream succeeded, the source and receiver snapshot GUIDs matched, and
the receiver stayed unmounted. The fixture datasets and key were
removed. The planner now rejects this known-unavailable key state.
Production receiver credential custody and scheduling remain open.

A disposable November 28 native receive preserved the source snapshot
GUID but assigned a different transaction group to the received
snapshot. The Syncoid admission planner therefore compares
destination-only snapshots with the receiver-side anchor transaction
group. If the anchor is represented only by a receiver bookmark, it
cannot order destination-only snapshots and reports the divergence for
manual review. Cross-pool numeric comparisons are excluded.

### Required offline catalog coverage

- [x] Validate an independently supplied version 1 coverage manifest
  against the exact native key generations and backup IDs declared by
  the recovered catalog. The controller's macOS Bash and jq fixture
  accepted two key generations and rejected the wrong generation,
  missing backup, wrong target, duplicate requirement, and unsupported
  manifest version. A malformed catalog returned a generic error with
  no synthetic material. Structure-only invocation remains supported.
- [ ] Exercise native recovery for the production manifest with Infisical
  and the source host unavailable. On November 28 the trusted
  controller's explicit local resolver still returned exit 1 for the
  `encryption-password` reference.

### TPM keyring credential reapply

- [x] Preserve the installed reusable TPM keyring helper and unit
  during equivalent active reprovisioning. On November 28 the
  privileged Linux reconciliation fixture verified first activation,
  unchanged inode and modification times on reapply, and exit 20
  for active drift or a pending systemd reload. The actual Legion
  hook took its host-owned-unit skip and preserved its invocation.
  A fresh GNOME login under the reusable unit remains unverified.

### Sender and receiver incremental anchors

- [x] Require an actual receiver snapshot for incremental admission.
  Accept the matching sender snapshot or bookmark. Use receiver-local
  transaction groups to establish that no later or ambiguous snapshot
  would require rollback. A resume token must refer to the current
  receiver base and a distinct, real sender target snapshot.
- [x] On November 28, a disposable encrypted receiver on Proxmox
  accepted an incremental from a sender bookmark and produced a
  matching target GUID. After the fixture's receiver base snapshot
  was removed and only its bookmark remained, the next incremental
  was refused and created no target snapshot. The AES-256-GCM
  receiver remained unmounted. The fixture datasets and ephemeral
  key were removed. Production receiver admission and scheduling
  remain open.

- [x] Verify interrupted initial receive admission. On November 28,
  Proxmox's disposable AES-256-GCM receiver produced a token with a
  target GUID and no nonzero base GUID before the first snapshot
  existed. OpenZFS resumed it and produced the matching snapshot
  GUID. The token cleared and the receiver stayed unmounted. Use
  `baseGuid: null` in normalized observations for this initial case.
  Planner fixtures accept the empty receiver and reject a completed
  history, retained bookmark, or unknown target. Production SSH
  identity and scheduling remain pending.

- [x] Compare stream requirements with observed receiver pool
  features before admitting a transfer. Supply normalized feature
  names without the `feature@` prefix. An empty stream feature list
  means the selected stream was checked and has no extra requirements.
  Omitted evidence blocks admission. On November 28 a disposable
  Proxmox pool with large blocks disabled refused a large-block send
  and accepted the same standard-block stream. The receiver's
  encrypted, unmounted snapshot had the matching GUID. No production
  pool feature or scheduled send was changed.

### Scope controller SSH fallback credentials

- [x] Add a controller SSH proxy that resolves only the enrolled target's
  exact service-token pair, drops inherited service-token variables, and
  retains the known LAN and Cloudflare routes. Synthetic macOS tests
  verified complete and incomplete credentials for all four mapped hosts
  and rejected an unenrolled name before resolving any credential.
- [x] Deploy the scoped helper to the Omen controller entry point. On
  November 28 strict-key LAN and forced Cloudflare SSH both passed.
  The Cloudflare route reported a loopback peer at Omen. The prior file
  is retained at `~/.ssh/omen-ssh-proxy.sh.pre-omen-scope` for targeted
  rollback. The Coolify and Zen controller entries still need their
  own route canaries and adoption.

- [x] Deploy Install Doctor `51f62b3e` at the Coolify controller
  entry point. Both strict-key paths returned the same Coolify boot
  ID. The forced Cloudflare path reached the host's IPv6 loopback
  SSH listener. The exact installed file matched the approved
  revision. The previous helper remains at
  `~/.ssh/coolify-ssh-proxy.sh.pre-coolify-scope` for targeted rollback.
- [ ] Verify Zen connectivity before deploying the shared helper
  to its controller entry. The temporary scoped forced-Tunnel
  candidate reached a WebSocket handshake error on November 28.
  Its target credentials stayed scoped to Zen. The installed
  Zen helper was not changed.

### Warm and verify a native snapshot before private capture

- [x] Add a read-only Linux OpenZFS source helper that checks the
  configured mount and required file, selects the latest hourly
  snapshot within two hours, and opens a required immutable file
  before a consumer enters its private mount namespace. On
  November 29 UTC, Omen returned the exact current snapshot and
  rejected wrong dataset and parent-traversal inputs. No upload or
  snapshot creation is performed by the helper.
- [x] Adopt the shared helper in the Omen scheduled writer and verify
  a completed service run with the deployed revision.
  Omen revision `5f6730a` installed the shared helper and passed
  the private-namespace source preflight. On November 29 UTC,
  invocation `f70c8270fc094b3e87eed47e7043f549` captured
  `host/omen-coolify-recovery/2026-11-29T00:14:11Z`. The independent
  receiver restored both encrypted SQLite copies and the proxy
  archive, passed database integrity, and matched the source proxy
  digest. This was a manual start of the installed service.

### PBS data-key separation

- [x] Measure active PBS key generations on both reachable workstations.
  On November 29 UTC, Legion and Omen reported the same full native key
  fingerprint, with private tmpfs cleanup on both. See the
  [offline recovery runbook](../../../docs/FLEET-OFFLINE-RECOVERY.md#shared-active-pbs-encryption-key-november-29).
- [x] Add a streamed native fingerprint check for a pinned PBS key.
  Verify expected, mismatch, invalid key, and invalid argument on Legion
  and Omen without writing key contents to disk.
- [ ] Restore authoritative PBS connectivity and map protected historical
  generations to verified native key fingerprints.
- [ ] Preserve historical material in the offline package and verify it
  with the controller's approved `encryption-password` reference.
- [ ] Issue distinct scoped host credentials and PBS data keys, test
  correct-key and wrong-key recovery with both host identities, then
  activate new captures per host without changing historical backups.

### Local observability diagnostics

- [x] Report a distinct workstation-doctor warning when a ready Linux Alloy
  collector has missing, invalid, or stale Prometheus successful-send times.
  Seven fixture cases passed. On November 29 UTC, Legion's live metrics
  produced a warning at 1,575 seconds against the five-minute diagnostic
  budget. The finding measures exporter progress; destination replay and
  independent Loki delivery verification remain open.

- [x] Exercise native historical and current backup restore from a
  passphrase-encrypted disposable catalog without the original sources
  or network. Both Restic snapshot digests matched and the current
  password was denied against the historical repository. Production
  password custody and native production restores remain open.

- [x] Verify encrypted identity and catalog SHA-256 digests against
  explicit independently recorded values before decryption. The
  synthetic preflight passed on macOS and Legion Linux. Swapped pins,
  tampered ciphertext, a missing file, a symlink and a malformed pin
  were rejected. Production custody remains open.

### Constrain Syncoid SSH source commands

- [x] Require an explicit dataset in the operator-owned SSH forced
  command. Validate exact read and send argument shapes and bound
  streaming filters to the observed options. A Legion native
  canary allowed its scoped list and property query and refused a
  different dataset. Fixtures checked streaming, unrestricted
  queries, recursive send, unstaged resume tokens and filter
  operands. This verification did not enroll a production key.
- [ ] Verify the native remote Syncoid command handshake and bind
  any resume token to the authorized dataset before allowing it.

- [x] Accept the exact native Syncoid SSH master startup and echo
  probe without executing a shell command. On November 29 Legion's
  installed Syncoid 2.3.0 connected to an isolated OpenSSH listener
  with a disposable restricted key. It completed full and incremental
  sends from the pinned fixture dataset. Source and receiver snapshot
  GUIDs matched. Both receives inherited AES-256-GCM and stayed
  unmounted. The same key was denied for an out-of-scope dataset.
  Cleanup removed the fixture key, datasets and listener. The
  cross-host receiver and resume-token authorization remain open.

- [x] Bind remote resume tokens to the pinned dataset. On November 29,
  the Legion OpenZFS canary decoded the token with native `zstream`,
  checked the live target snapshot GUID, and required the incremental
  base GUID to be present as a snapshot or bookmark in the pinned
  dataset. A restricted SSH session resumed an interrupted initial
  stream. Native Syncoid 2.3.0 over that same SSH transport resumed
  an interrupted incremental stream. The snapshot GUIDs matched,
  both encrypted targets stayed unmounted, and both tokens cleared.
  The same SSH key refused a valid token for a child dataset without
  writing stream bytes. Fixture datasets and keys were removed.
  This was an isolated same-host transport test. Production
  receiver identity, cross-host operation and scheduling remain open.

  [OpenZFS send and receive](https://openzfs.github.io/openzfs-docs/Basic%20Concepts/Operations/Send%20and%20Receive.html)

- [x] Verify the pinned sender over a real cross-host SSH connection.
  Proxmox Syncoid 2.2.0 pulled the Legion fixture, resumed an
  interrupted incremental stream, and restored a matching file from
  an AES-256-GCM receiver. The ephemeral key denied the home dataset.
  Neither host's production SSH configuration changed. See the
  [Legion recovery evidence](https://github.com/heymegabyte/legion.megabyte.space/commit/82f74b7).
- [ ] Enroll persistent scoped replication principals and recoverable
  receiver encryption, then verify scheduled production transfers.
- [x] Verify raw ZFS receiver key material from a versioned recovered
  catalog. On November 29 the enrolled Proxmox native fixture checked
  exact encryption root, snapshot GUID, and key generation. It
  rejected an incorrect key and mismatched metadata, left the key
  unloaded after preflight, then restored a matching file with the
  explicit native recovery procedure. No production key was used.

- [x] Require sender-local creation order for incremental resume.
  The planner withheld the resume digest for reversed, tied, and
  missing bookmark order. A newer sender snapshot passed with both
  snapshot and bookmark base evidence. The 13 admission tests passed.
  Production receiver enrollment remains gated on offline custody.

- [x] Enforce sender-local resume order in the native SSH wrapper.
  The command fixture rejected older and equal sender targets. On
  November 29, Legion's native OpenZFS resumed an interrupted
  incremental stream using only a sender bookmark for the base.
  The receiver token cleared and the snapshot GUID matched. The
  disposable datasets were removed and both pools remained healthy.

### Proxmox TRIM rollout, November 29

Install Doctor revision `c14a44b5` checks discard capability before
reconciling auto-TRIM and weekly TRIM. Fixtures covered NVMe,
rotational, mixed, denied Samsung SM951, unknown device, and unavailable
topology. The live node classified `kasm`, `optane`, and `rpool` as
supported and `storage` as unsupported. Both storage leaves reported
zero discard capability.

The receiver disabled the unsupported weekly TRIM timer and verified
the storage scrub timer was still active. The scoped source patch was
applied to the installed helper with the local mail, SMART and PBS
differences preserved. Installed SHA-256 is
`fdf33e3f1f2e1e931aa9db667c2d105b281448856f88e7b858727ab7f6da9905`.
Two live runs of the TRIM reconciliation branch left all four pools
and their timers in the expected state. The broader helper was not
run. Its prior executable is saved as
`/usr/local/bin/fleet-proxmox-pbs-converge.rollback-c14a44b5`.
The fleet-wide scheduler and canary tasks remain open.

### Offline recovery envelope fixture, November 29

The controller's existing `get-secret --exists` interface could
not resolve `encryption-password`, `ENCRYPTION_PASSWORD`, or
`AGE_PASSWORD`. No values were emitted. The production task
remains open for the designated secret, an independently accessible
encrypted package, and a recovery drill outside the normal secret
service and receiver credential binding.

A disposable age 1.3.1 fixture encrypted a versioned catalog to a
generated recipient, then passphrase-encrypted its private identity.
After removing the plaintext identity and recipient files, an
incorrect passphrase failed and the correct passphrase unlocked the
identity and recovered the byte-identical catalog. The fixture used
synthetic material and was removed after verification.
[age passphrase-protected identities](https://pkg.go.dev/filippo.io/age#hdr-Passphrase_protected_key_files).

### Proxmox scrub ownership and windows, November 29

Install Doctor `4c49755a` prevents the workstation provisioning path
from enabling a monthly timer where a weekly timer is enabled. The
Proxmox path disables duplicate monthly timers only after enabling and
checking the weekly timer. The installed scoped Proxmox patch passed
two repeat runs. All four pools retained one weekly timer.

The drop-ins at `config/proxmox/zfs-scrub` in `4854c541` moved
`rpool` to Tuesday noon and `storage` to Thursday noon Eastern,
outside the observed overnight backup window. The installed files
matched source. Both services were inactive before and after rollout.
The prior systemd stamps are retained at
`/var/lib/install-doctor/proxmox-scrub-window-4854c541`.
The live stamps were advanced as a one-time schedule migration to
prevent immediate catch-up. ZFS records still identify November 23
as the last successful scrub for both pools.

To roll back, stop only the two affected timers, remove their
`60-fleet-window.conf` files, restore the saved stamps when appropriate
for the current date, reload systemd, and start those same timers.
Check whether the old calendar would start catch-up before restarting.
Use completed scan dates and error counts from `zpool status` for the
first execution proof. Both new-window runs remain pending.

### Proxmox scrub completion telemetry, November 29

Install Doctor `bc0a140a` writes completed OpenZFS scan timestamps
and error counts atomically into the existing Alloy textfile
directory. It publishes a pool result only for a finished scrub.
The live five-minute timer is active. A scheduled activation at
19:12:30 UTC exited zero and refreshed the textfile. Destination
Prometheus returned exactly one timestamp and one error series
for each of the four Proxmox pools. All reported zero errors.

The existing Grafana PBS dashboard now reads these results alongside
Legion. Both dashboard queries returned six series across the two
hosts, distinguished by instance and pool. Roll back the exporter
with `systemctl disable --now proxmox-zpool-scrub-metrics.timer`,
then remove only its provisioned units, helper and textfile and reload
systemd. For the dashboard, restore the saved `pbs-app.json.rollback-b4cea82`
from the provisioned dashboards directory. The collector output reflects
the latest completed scrub, not the date a timer was reconfigured.
[Grafana rollout](https://github.com/heymegabyte/grafana.megabyte.space/commit/b4cea82).

- [x] Qualify receiver-head evidence for incremental Syncoid admission.
  On November 29 the enrolled Proxmox host used OpenZFS userspace
  2.3.9 and kernel 2.4.2 on a disposable file-backed pool. An exact
  `zfs get -Hp -o value written@base DATASET` read returned zero
  immediately after the snapshot and 14,336 bytes after deleting
  one file without creating a second snapshot. The pool and scratch
  file were removed.

  The read-only admission planner requires a write-count sample
  tied to the selected receiver snapshot GUID. It blocks a missing
  or different GUID or nonzero writes, including incremental resume.
  Initial receives without a common anchor do not need this sample.
  Collect the property and GUID together with the receiver locked
  against writers and refresh immediately before transfer. No
  production transfer was started or enrolled.

  [OpenZFS written snapshot property](https://openzfs.github.io/openzfs-docs/man/v2.3/7/zfsprops.7.html)

  A separate disposable AES-256-GCM dataset reported zero bytes
  with its key unloaded and both `mounted=no` and `readonly=on`.
  The receiver can therefore collect this metadata without
  mounting or unlocking that replica.

- [x] Collect the receiver-head sample with
  `scripts/read-syncoid-receiver-head.sh DATASET DATASET_GUID SNAPSHOT SNAPSHOT_GUID`.
  The probe checks the dataset and snapshot GUIDs and reads the
  unmounted read-only state and written bytes twice. Use the
  resulting object as `destination.anchorWrites` in the admission
  observation. Run under the receiver's existing read authority
  while replication holds the receiver's writer exclusion.

  On November 29 the exact probe rejected a mounted encrypted
  dataset and a wrong anchor GUID. The unmounted read-only dataset
  returned zero bytes with its key unloaded. A change after the
  snapshot returned 89,088 bytes without creating a new snapshot.
  Scratch storage and its temporary key were removed. The full
  installer-engine suite on `974e33a3` completed with 650 passing,
  nine platform skips, and zero failures. The receiver probe has
  not been enrolled in a production replication job.

- [x] Install the exact receiver probe on enrolled Proxmox at
  `/usr/local/libexec/install-doctor/read-syncoid-receiver-head`.
  The root-owned executable from `fd6f28ab` has SHA-256
  `6b93f637a9b8a8424a7495723f88b4579399f5714b3b5c877bb3b6a17ffba92a`.
  Reapplication returned unchanged. On November 29 the existing
  unprivileged `nobody` account used the deployed helper without
  ZFS delegation to read the expected zero-byte count on a disposable
  encrypted receiver. The key stayed unloaded and the dataset stayed
  unmounted and read-only. The file-backed pool was removed and
  existing pools reported healthy. No persistent identities or
  scheduler entries were created. Removal of the matching executable
  rolls back this additive deployment.

- [x] Verify an offline native key against a quarantined ZFS receive
  without changing the retained catalog identity. On November 29 a
  disposable Proxmox AES-256-GCM raw receive used a different
  encryption-root path. The verifier accepted the exact original
  catalog root with the received GUID and accepted the legacy
  same-name catalog form. It refused a different original root and
  the wrong snapshot GUID. The receiver stayed locked and
  unmounted, and the scratch pool and keys were removed. Legion's
  genuine archive remains gated on authorized offline key custody.
