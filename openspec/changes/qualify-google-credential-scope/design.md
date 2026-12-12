## Read-only preflight

Pass each command a reviewed JSON file containing identifiers only.
The Google file contains operatorAccount, projectId, projectNumber,
parent.type, parent.id, serviceAccount.email and serviceAccount.uniqueId.
The Infisical file contains origin, organizationId, projectId, environment,
environmentId, path and folderId. Keep exact identities in approved
operator-controlled configuration.

The Google checker uses the selected configured CLI account and calls
project and service account metadata reads. The Infisical checker expects
an independently configured INFISICAL_TRUSTED_ORIGIN and a broker-provided
INFISICAL_METADATA_TOKEN. Supply it through the approved runtime without
printing it or storing it in the scope file. It performs only project and
folder metadata GET operations without following redirects.

A passing preflight proves metadata agreement for the reviewed scope.
Workload permissions, allowed secret access, unauthorized denial, and
recovery require independent evidence. Live issuance remains pending until
the scope is verified and approved. Prefer short-lived access where the
provider supports it.
