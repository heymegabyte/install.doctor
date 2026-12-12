# Discover GlusterFS pool peers during provisioning

**Architect Role:** assigned

## Why

A newly provisioned GlusterFS server needs a trusted storage pool member to join. The linked review requires DNS SRV discovery under the operator's `PUBLIC_SERVICES_DOMAIN` so peer addresses can change without an Install Doctor revision. [GitHub issue #28](https://github.com/heymegabyte/install.doctor/issues/28) · [Pull request #58](https://github.com/heymegabyte/install.doctor/pull/58)

## What changes

- Add an opt-in Chezmoi post-apply script for Linux GlusterFS servers to discover and probe a seed peer.
- Preserve engine-owned apply boundaries and treat established local pool membership as authoritative.
- Test discovery and peer selection with local command fixtures.

## Impact

The opt-in affects GlusterFS server onboarding. The operator continues to own DNS publication, private peer reachability, and volume and brick management.
