# Spec Delta

## Purpose

Protect Cargo sparse index consumers from invalid cached or upstream metadata while preserving valid registry behavior.

## ADDED Requirements

### Requirement: Validate sparse index responses
The proxy SHALL validate Cargo sparse crate-index bodies before returning or caching them, regardless of whether they come from upstream, a fresh cache entry, or stale fallback.

#### Scenario: Valid index
- **WHEN** a sparse crate-index body contains one or more newline-delimited JSON objects with nonempty string `name` and `vers` fields and every record matches the requested crate name case-insensitively
- **THEN** the proxy accepts and serves the original bytes, including a final newline if present.

#### Scenario: Invalid index
- **WHEN** the body is empty, HTML, invalid UTF-8, malformed JSON, contains blank interior records, non-object records, missing or invalid `name` or `vers`, or a mismatched crate name
- **THEN** the proxy neither serves nor caches that body as a successful sparse index response.

### Requirement: Recover without serving invalid cache
The proxy SHALL treat an invalid fresh or stale cached sparse entry as unusable without deleting it and SHALL try the existing upstream candidates in their existing order.

#### Scenario: Invalid cached entry and valid candidate
- **WHEN** a cached entry is invalid and an existing upstream candidate returns valid index metadata
- **THEN** the proxy serves and caches the valid response.

#### Scenario: Authoritative absence takes precedence
- **WHEN** no candidate returns valid metadata and one or more return 404, 410, or 451
- **THEN** the proxy returns the most recent such status and its own body, even if a valid stale entry or later transient failure exists; a later valid 200 wins immediately.

#### Scenario: Transient failure with valid stale entry
- **WHEN** no candidate returns valid metadata or an authoritative missing status and the stale cache contains a valid index
- **THEN** the proxy serves that stale entry using its existing stale-hit behavior.

#### Scenario: No valid candidate or stale entry
- **WHEN** no candidate returns valid metadata or an authoritative missing status and stale data is invalid or absent
- **THEN** the proxy preserves the last non-200 status and last nonempty error body, except that a later invalid 200 or unexpected 304 is a sanitized 502; transport exceptions do not overwrite the preceding outcome.

### Requirement: Avoid unsafe conditional revalidation
The proxy SHALL strip client If-None-Match and If-Modified-Since from scoped sparse-index upstream requests and SHALL validate every representation independently.

#### Scenario: Conditional request with valid representation
- **WHEN** a client sends conditional validators and the proxy has or fetches valid sparse metadata
- **THEN** it returns the validated representation as HTTP 200, with no response body for HEAD.

#### Scenario: Unexpected 304
- **WHEN** an upstream returns 304 despite an unconditional scoped request
- **THEN** the proxy treats it as a sanitized 502 candidate failure, does not refresh or validate cached bytes on its account, and never forwards the 304.

### Requirement: Preserve unrelated routes and policy
The proxy SHALL restrict this validation to Cargo sparse crate-index paths and preserve generated Cargo config, crate downloads, other repositories, credentials, candidate order, and network policy.

#### Scenario: Generated Cargo config
- **WHEN** a client requests cargo-proxy/config.json
- **THEN** the existing generated configuration response remains available without crate-index validation.

#### Scenario: Non-index request
- **WHEN** a client requests a crate archive or another repository
- **THEN** existing response and cache behavior remains unchanged.

#### Scenario: Missing crate remains missing
- **WHEN** no valid candidate exists and a candidate returns HTTP 404, 410, or 451
- **THEN** the proxy preserves the most recent missing status even if stale metadata exists.
