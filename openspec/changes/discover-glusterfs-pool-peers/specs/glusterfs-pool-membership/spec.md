## ADDED Requirements

### Requirement: Explicit GlusterFS pool enrollment

Install Doctor SHALL only attempt GlusterFS enrollment during a legacy Chezmoi post-apply run on a Linux host with `INSTALL_DOCTOR_GLUSTER_JOIN=1` with the GlusterFS CLI and an explicit services domain.

#### Scenario: Host is ineligible

- **WHEN** opt-in, Linux, the CLI, or an explicit services domain is absent, or the installer engine owns post-install actions
- **THEN** the hook performs no DNS lookup or GlusterFS operation

### Requirement: Discover a seed from DNS

The enrollment hook SHALL discover seed hostnames through an SRV query under the configured `PUBLIC_SERVICES_DOMAIN`. It SHALL accept only valid targets for the standard Gluster management port, skip local targets, deduplicate names, and try lower numeric SRV priorities first.

#### Scenario: A preferred seed is unavailable

- **WHEN** the local host is standalone and the first valid remote seed cannot be probed
- **THEN** the hook tries the next eligible seed and stops after a successful join

#### Scenario: No eligible remote seed exists

- **WHEN** DNS explicitly reports the service unavailable, returns no records, or offers only invalid or local targets
- **THEN** the hook issues no peer probe

### Requirement: Preserve existing pool membership

The enrollment hook SHALL check local pool state and limit changes to peer probes on a confirmed standalone server.

#### Scenario: Local pool already has members

- **WHEN** the local pool has an existing remote member, including a disconnected member
- **THEN** the hook performs no peer probe

#### Scenario: Membership or join cannot be confirmed

- **WHEN** the hook cannot read local pool state or all eligible seed probes fail
- **THEN** the hook reports failure instead of claiming that the host joined a pool
