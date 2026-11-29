# Fleet offline recovery catalog

The design uses a dedicated age recipient for the encrypted catalog.
The matching private identity is in a separate passphrase-encrypted age
file. The authorized controller holds the logical `encryption-password`
through its existing protected `get-secret` authority. Ordinary hosts
receive neither that password nor the private identity.

## Catalog and custody

A version 1 catalog is a JSON object with `version: 1` and an
`entries` array. Each entry has a unique combination of `kind`,
`target`, and `generation`, plus the native recovery material encoded
in `material`. Use `encoding`, an optional native `fingerprint`, and
a nonempty `backupGenerations` array of distinct generation identifiers. Include key material and the
minimum bootstrap access needed by the covered services. Preserve
historical entries until their recovery points expire or their replacement
has passed a restore. Use the service's native keys and encryption
formats.

Hold the two encrypted files outside the primary failure domain.
Record their ciphertext hashes, catalog version, and custody in an
independently authenticated recovery record. The hashes provide a
comparison against that record. They should not be inferred from a
catalog obtained from an untrusted location. Production plaintext
belongs only in protected volatile storage on the trusted controller
or an isolated recovery machine. Keep secret values out of terminal
output, scripts, command arguments and repository history.

## Required recovery coverage

Maintain a non-secret version 1 coverage manifest with the approved
recovery record. Its `required` array has one entry per required key
and backup pair. Each entry contains `kind`, `target`, `generation`
for the exact native key generation, and `backupGeneration` for the
exact retained backup. List older key generations while any retained
recovery point depends on them. Obtain the manifest independently of
the catalog so omitted catalog entries are detectable.

Use `--require-coverage requirements.json` before encrypting or
accepting a recovered catalog. The check verifies every declared
pair is present. The native restore and expected digest comparison
prove each key can actually unlock its recovery point.

## Native age workflow

Use age from a verified source. Run inside a private directory on
approved volatile storage. Supply the authorized password only at the
native age TTY prompt.

```sh
set -e
set -o pipefail
umask 077
age-keygen 2>recipient.log | age -p -o identity.age
sed -n 's/^Public key: //p' recipient.log > recipient.txt
test -s recipient.txt
bash scripts/validate-offline-recovery-catalog.sh --require-coverage requirements.json < catalog.json
age -R recipient.txt -o catalog.age catalog.json
```

The pipeline encrypts the private key without a plaintext key file.
Keep the recipient available for encrypting future catalog revisions.
Use fresh output paths for a replacement so the last verified package
remains available while validating the new copy. The age manual
documents passphrase-encrypted identity files and their prompt.
[age manual](https://github.com/FiloSottile/age/blob/v1.3.1/doc/age.1.ronn)

In an isolated recovery environment, verify the ciphertext against the
approved record. Load the two expected SHA-256 digests from that
independent record, stage the package in a private directory, and run
the preflight before decrypting into protected volatile storage:

```sh
umask 077
bash scripts/verify-offline-recovery-package.sh . "$expected_identity_sha256" "$expected_catalog_sha256"
age -d -i identity.age -o recovered-catalog.json catalog.age
bash scripts/validate-offline-recovery-catalog.sh --require-coverage requirements.json < recovered-catalog.json
```

Use the native client for each covered key and restore a known artifact
against its expected digest. Confirm retained historical entries work
as well. Run a wrong-password and unrelated-identity denial fixture
using synthetic data. Remove temporary plaintext before reconnecting
the recovery environment. Revoke an exposed package passphrase only
after the authorized successor decrypts and covers the retained keys.

## Verification status

On November 27, 2026, age 1.3.1 on the trusted macOS controller
encrypted and recovered a synthetic version 1 catalog byte for byte.
The protected identity also decrypted the catalog with process network
access denied. A wrong password and an unrelated age identity exited
with failure and produced no plaintext. The temporary artifacts were
removed. No production key or password was used.

The same controller has a protected encrypted historical PBS key file.
Its installed `get-secret` did not resolve either case of the intended
logical password reference during verification. Production package
creation, independent custody, rotation of the historical passphrase,
and native restore tests for each covered historical key remain open.

### Live host-identity boundary check

On November 27, the enrolled macOS workstation and Ubuntu runner
used their existing machine identities to authenticate independently.
Only HTTP status codes were recorded. Each identity read its own
production Sentry DSN (HTTP 200). Reading the same key in the peer
host's project returned 403. Requests for the key in development,
and for the administrative and `encryption-password` names in the
caller's own production scope, returned 401 for both identities.
These were read probes. They do not attest identity-management
permissions or prove the protected password is present anywhere.

The Ubuntu probe used Node's system CA trust after its bundled CA
set rejected the presented chain. TLS verification remained active.
Legion's operator context still lacked both the host binding and
the provisioned Universal Auth credential. These results cover the
two enrolled identities and leave Legion enrollment, production
catalog custody, and native historical-key recovery open.

### Controller recovery reference, November 28

The installed controller resolver's host-specific local store existed.
File presence checks found none of the exact entries
`encryption-password`, `ENCRYPTION_PASSWORD`, or `AGE_PASSWORD`.
The explicit local existence checks also failed. The controller
therefore needs the authorized recovery password reference restored
to its protected local store before it can create or validate a
production single-password package. Recheck that reference with
`INSTALL_DOCTOR_SECRET_BACKEND=local get-secret --exists encryption-password`.
Then prove native historical recovery with the approved package and
ordinary secret services unavailable. No secret contents were read
during the file presence checks.

### Shared active PBS encryption key, November 29

Legion and Omen independently resolved their enrolled
`PBS_ENCRYPTION_KEY` reference and ran native
`proxmox-backup-client key show` in private tmpfs. Both returned
the same complete fingerprint:

`b9:f6:86:7c:47:8f:8a:6b:c4:9e:d8:a4:14:5b:4b:2a:99:6e:44:16:c4:cc:9f:fd:5b:18:ed:fc:18:15:00:00`

Only the fingerprint left either host. This identifies shared
active PBS key material across the two enrollments, regardless of
how their secret references or transport identities are named.
The observation does not associate every historical generation
with this fingerprint.

Preserve the shared key under the trusted recovery authority and
pair it with each historical generation confirmed by a native
restore. Provision distinct PBS data keys and scoped transport
identities for new host writes only after the exact retained
historical baseline is recoverable independently. Exercise the
successor in a separate host-scoped canary group, confirm the new
fingerprint at capture and restore, deny cross-host access, and
verify the protected older generation remains readable. A
passphrase change alone does not separate the data keys.

### Check a pinned PBS key before a rotation canary

Pass the enrolled host's native key to `verify-pbs-key-fingerprint`
through stdin. Use a Bash shell with `pipefail` so failure of the
secret reader fails the whole check.

```bash
set -o pipefail
get-secret PBS_ENCRYPTION_KEY | verify-pbs-key-fingerprint "$expected_fingerprint"
```

On November 29 UTC, the helper accepted the enrolled key on Legion
and Omen and rejected a different expected fingerprint, invalid key
input, and a malformed fingerprint argument on both hosts. The
checks passed the key through a pipe and stored only the test script
in temporary storage. The native fingerprint is key metadata.
Require a separate successful encrypted capture, failed wrong-key
restore, and successful correct-key restore before activation.

[Proxmox client encryption and recovery](https://pbs.proxmox.com/docs/backup-client.html#encryption)

### Isolated native Restic recovery fixture, November 29

Restic 0.19.1 created two disposable encrypted repositories with
independent synthetic passwords and exact snapshot IDs. The age 1.3.1
package carried both historical and current entries. Originals and
plaintext provisioning copies were removed before restore.

The macOS rescue process ran under a network-deny sandbox. It checked
both ciphertext hashes, decrypted the passphrase-protected identity
and catalog, and validated exact catalog coverage. Restic restored both
snapshots with content verification. Both restored digests matched the
original. The current password failed to open the historical repository
with native exit status 12. Fixture artifacts were removed afterward.

This drill used disposable local repositories. The approved production
password, independent R2 access, and native historical PBS restore
remain separate production prerequisites.

### ZFS receiver keys

Store a raw ZFS encryption key as kind `zfs-encryption-key`,
encoding `base64-raw-32`, and target equal to the exact encryption
root. Use the approved key generation and include the retained ZFS
snapshot names in `backupGenerations`. Record each native snapshot
GUID separately in the authenticated recovery record. The key belongs
in the encrypted catalog. Snapshot names and GUIDs can appear in
the independent coverage evidence.

After decrypting and validating the catalog on the isolated receiver,
check its native key against the imported encryption root and expected
snapshot without loading or mounting it:

```sh
bash scripts/verify-offline-zfs-recovery-key.sh "$encryption_root" "$snapshot" "$snapshot_guid" "$key_generation" < recovered-catalog.json
```

If the isolated receiver uses a different dataset name, pass the
original root from the authenticated recovery record as the final
argument. Keep the snapshot suffix and any descendant dataset
suffix unchanged. The verifier uses the original name for the
catalog lookup and checks the received snapshot's native GUID.

```sh
bash scripts/verify-offline-zfs-recovery-key.sh \
  "$received_root" "$received_snapshot" "$snapshot_guid" \
  "$key_generation" "$original_catalog_root" < recovered-catalog.json
```

The verifier uses temporary key material only under tmpfs and
`zfs load-key -n`. The fixture on enrolled Proxmox operated in
private network and mount namespaces. It unloaded an AES-256-GCM
key, removed the original ephemeral key file, verified that the
correct catalog key passed without persisting an unlock, and
rejected an incorrect key, snapshot GUID and key generation.
An explicit native load followed by a read-only mount restored
the expected SHA-256. The catalog was synthetic and the fixture
was removed. Production custody still requires the authorized
controller's `encryption-password` binding and encrypted package.
