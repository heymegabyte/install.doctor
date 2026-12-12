# Helm catalog migration

**Architect:** Codex

**Architect Role:** assigned

Preserve the optional Graylog and Thanos entries with exact chart version
pins. Make external values files explicit so operators can configure
persistent storage, dependencies, and secret references. Use the official
Graylog chart with its open-source image and the Thanos community OCI chart.
Remove the archived Kubeapps recipe from the installation catalog. The default
Ansible host app assignments do not select any of these three entries.

The replacement commands are for new installations. Review existing
selectors, state, and backups before migrating a live release.
