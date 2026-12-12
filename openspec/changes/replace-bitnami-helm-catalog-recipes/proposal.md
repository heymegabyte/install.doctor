# Replace retired Bitnami Helm catalog recipes

The optional Ansible Helm catalog advertises Kubeapps, Graylog, and Thanos
commands that depend on the former public Bitnami catalog. Kubeapps is
archived. Graylog and Thanos have maintained replacement charts. Existing
cluster workloads and persistent storage require separate migration plans.

**Architect:** Codex

**Architect Role:** assigned
