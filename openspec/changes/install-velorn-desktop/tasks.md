# Tasks

- [x] Verify the upstream platform matrix, sizes, and digests.
- [x] Identify the existing binary installation limit and desktop package boundary.
- [x] Implement digest-bound desktop artifact preparation and activation with bounded staging and rollback.
- [x] Connect profile selection and unsupported-host handling to the canonical plan used by the signed online bootstrap.
- [ ] Verify the signed production bootstrap after release publication.
- [x] Verify profile decisions, dishonest metadata, interrupted download, install, and rerun in isolated fixtures.
- [ ] Verify native desktop launch.
- [x] Document the supported ComfyUI handoff.
- [ ] Qualify both macOS architectures and Linux x64 in disposable desktop environments.

- [x] Reverify type-safe artifact hashing against the Installer Engine gate and an isolated digest-pinned AppImage activation fixture. The fixture did not launch the application.
