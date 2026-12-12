## ADDED Requirements

### Requirement: Helm catalog selects maintained chart sources

The optional Helm catalog SHALL pin its maintained Graylog and Thanos
charts and SHALL exclude archived Kubeapps and unsupported Bitnami recipes.

#### Scenario: Provision a fresh optional installation

- **WHEN** an operator selects Graylog or Thanos
- **THEN** the recipe specifies the maintained chart, exact version, and
  required operator-supplied values file
- **AND** the chart's rendered images do not depend on Bitnami Legacy
