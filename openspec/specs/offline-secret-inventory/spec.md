# offline-secret-inventory Specification

## Purpose
Verify tracked offline template filenames against their metadata when identity policy checks run.

## Requirements

### Requirement: Verify offline metadata in identity policy CI

Changes to offline template stores or the inventory checker SHALL trigger
identity policy CI and verify the tracked filenames against the inventory.

#### Scenario: Detect an offline template change

- **WHEN** a tracked offline filename changes without its inventory metadata
- **THEN** the focused policy workflow fails its inventory step

### Requirement: Track the active offline template filenames

The offline inventory SHALL describe the Git-tracked filenames in each
configured template store after credential template retirements.

#### Scenario: Validate inventory after template retirement

- **WHEN** the inventory checker reads a checkout with retired templates absent
- **THEN** the remaining template filenames match the recorded count and digest
