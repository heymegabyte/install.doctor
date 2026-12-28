# Separate guide release on the operator host

## Decisions

1. Keep the default operation and theme-and-apply receipt byte-compatible. Add one optional literal selector after the operation. Reject extra arguments and arbitrary files. Use the existing nonblocking lock shared by both releases.
2. Give the reviewed set an independent release ID, staged record namespace and live receipt. Derive its destinations and expected inventory only from constants in this module. A second link to the same receipt in the other staging namespace is foreign.
3. The two reviewed renderer guides are emitted by agent-skills from vercel-labs/json-render 0.24.0. OpenSpec 1.16.0 emits a mixed-client verification guide under .agents. Omit its optional shell preauthorization line. Pin each finished file exactly. This release does not grant agent capabilities.
4. Link the same three directories from the two existing profile roots. Check the shared OpenCode, Codex and Gemini directories for a conflicting copy before application. Keep rollback possible after another client adds an unrelated conflicting copy.

## Validation

Use clean fixtures, independent receipt reversal, incompatible pins, hidden files, different owners, collisions, a simulated interrupted registration and both staging namespaces. Run on macOS and Linux. Qualify the three real sources on Legion in a separate home, then require independent approval and compare the exact live release with the approved bytes. Inspect the actual discovery output and protect the old release throughout.

## Risks and recovery

This is a single-writer protocol. Stop on concurrent profile edits. A repeat may finish only the exact previously recorded release. An explicit rollback removes owned links only, with the original and unrelated files preserved. On any drift, preserve evidence for review. Verification of local guidance cannot show that a given sandbox used it.
