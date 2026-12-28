# Legion Paperclip client qualification

The existing Legion user service resolves external provider names using the WARP stub in a private mount namespace. The stock Ubuntu systemd SSH include is owned by UID 0 on the host. That UID appears unmapped inside the namespace. OpenSSH consequently stops during client configuration, before host verification or authentication.

The candidate requires the packaged path, host root ownership and mode 0644. It provides a read-only copy of those bytes in the same location inside the process namespace. Host files, the original include symlink, host key checking, default client settings and credential selection stay unchanged. The resolver must already be the private user-owned mode 0600 file for the two WARP stub addresses. Nothing is installed on Omen.

## Offline tests

Run the following from this directory as the normal Legion account with system commands on PATH.

```sh
bash test-controller-launch.sh
./controller-launch.sh --check
./controller-launch.sh --check
```

The first command rejects changed permissions, mismatched paths and resolver drift. The preflight compares the effective SSH configuration without printing it, checks the original file bytes and resolves the provider. No SSH connection is established. A pass does not prove a remote agent can authenticate or finish a task.

## Controlled deployment

Install the reviewed script alongside the current user launcher. Preserve the original file and its mode. The existing launch contract passes no argument, so select the candidate only by explicitly supplying `--run`. Keep the broker reference and all existing service environment settings. The default command performs checks only.

Before switching, check active runs, outstanding checkout ownership, budget reservations and blocked work. Do not enable auto-recovery of held work. Drain the controller through its supported controls. Confirm the former controller is inactive. Apply only to the existing user unit. Do not create a parallel scheduler.

Verify loopback health, Cloudflare Access, the configured environment connection test, a bounded approved worker result and two subsequent CEO routine ticks. If any check fails, restore the original launcher, restart the same user service once and repeat the health checks. Keep SSH verification enabled throughout.
