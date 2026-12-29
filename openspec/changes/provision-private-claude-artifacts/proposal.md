# Provision private Claude artifacts on Linux

The native Claude RTK hook rejects group-writable persisted Bash output.
On Legion and OMEN the ordinary umask 0002 made native files mode 0664.
The Codex integration owner will apply an owner-only default ACL to the
Linux Claude projects root in workstation provisioning when ACL utilities
are installed and no default ACL is already present.

Prove fresh creation, repeat application, preservation of an existing
default ACL, and ordinary file modes outside the project tree. Verify a
native Bash search and exact RTK recovery on the approved profiles.
Legion and OMEN passed the live canaries with default ACLs and ordinary
launchers. Existing descendant directories retain their own ACLs.
