# Design

**Architect Role:** assigned

## Entry point

Place the hook in `home/.chezmoiscripts/universal` after package installation. Gate on explicit membership intent (`INSTALL_DOCTOR_GLUSTER_JOIN=1`), Linux, the availability of the `gluster` CLI, and legacy post-install ownership. Perform the guards before DNS or GlusterFS operations. The engine-owned path requires a separately selected typed effect to change membership.

## Discovery and trust

Use the host's configured resolver to query `_glusterfs._tcp.<PUBLIC_SERVICES_DOMAIN>` as an absolute name. Bound the query to one attempt with a three-second timeout. An operator configures the domain and publishes seed names reachable over the intended network. The SRV target `.` denotes an unavailable service. The peer-probe CLI takes a hostname and uses the standard Gluster management port, so only SRV records with port 24007 are eligible. Normalize and deduplicate validated names, and consider lower numeric priorities first. An empty or negative answer allows the initial seed to remain standalone. Surface operational failures separately where the resolver can distinguish them. [Gluster trusted storage pools](https://docs.gluster.org/en/latest/Administrator-Guide/Storage-Pools/) · [RFC 2782](https://www.rfc-editor.org/rfc/rfc2782.html)

## Membership

Query local pool state before probing. A known remote pool member makes a rerun a no-op, including during a peer outage. An unreadable pool state cannot authorize a probe. For a standalone server, skip names or addresses that identify the local host and try eligible seeds until one join succeeds. The seed shares its existing pool membership with the new server. Preserve the configured fail-safe privilege handling and report exhausted probe attempts. The script's mutation is limited to Gluster peer probing.
