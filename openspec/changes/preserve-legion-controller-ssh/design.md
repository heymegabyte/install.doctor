# Approach

The user namespace maps a system-owned regular file to an anonymous owner. Validate the original link, target, host ownership and mode before reading the installed file. Pass that file descriptor to Bubblewrap as an immutable, per-process copy mounted at the package target. Preserve the host symlink, the standard include tree and every client directive. Reopen the verified input on every new process. No system file is written.

Use the controller's existing WARP resolver addresses, loopback API and broker reference. Compare native and namespaced SSH configuration offline with strict host verification enabled. Probe name resolution separately. Neither command contacts an SSH server. Treat any differing option or invalid input as a failed qualification. Preserve the previous launcher for rollback. Staging does not restart the controller.
