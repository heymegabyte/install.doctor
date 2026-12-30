# Design

Use the current main tree as the starting point in a detached checkout. Compare branch tips with the same paths in main history before resolving conflicts. Match historical versions to their successors, carry forward independent behavior and use focused tests at affected boundaries. Preserve exact source parentage only for reviewed histories suitable for this public repository.

Keep workflow admission, signer pins, identities and external settings intact. The release migration remains covered by the separate control-plane-main-deployment-admission proposal. Do not execute machine provisioning as part of a merge or publish private workstation data. Recover changes by reverting the corresponding integration commit, selecting its mainline parent for a merge.

## Follow-up boundaries

Use the first published consolidation as the base. Preserve the source history of a rejected implementation when its compatible behavior can be recovered without importing sensitive material. Limit dependency updates to the independently compatible parts of a proposal. Validate lockfile integrity, strict source compatibility and the current release contracts. For host enrollment proposals, retain useful diagnostics without activating a service or accepting tokens. Keep branches containing private resource identifiers outside the integrated ancestry.
