# Design

**Architect:** codex

**Architect Role:** assigned

Select by desktop profile, host operating system, architecture, and any corporate policy before starting a download. The official v0.4.6 release supplies x64 Linux AppImage, x64 macOS DMG, and arm64 macOS DMG. Prefer the Linux AppImage for consistent unprivileged installation. Linux arm64 has no supported upstream asset. Source and digests come from the [official release](https://github.com/VelornLabs/velorn/releases/tag/v0.4.6) and GitHub's release API.

| Host | Artifact | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| Linux x64 | Velorn-0.4.6-linux-x86_64.AppImage | 419967064 | c8ec998c3e88b2c55023006e3481afacdfe0423a22bb7cdea0a1ec513d8c2501 |
| macOS arm64 | Velorn-0.4.6-mac-arm64.dmg | 401611051 | 9e6b9c20fc4af40c70c021966d586d971d0cc4f158e7f95d18d1559fe23b1d44 |
| macOS x64 | Velorn-0.4.6-mac-x64.dmg | 422673179 | 067bfb918b5e852ae01e735270182df746522b0233c1f715f67287a6190c33b6 |

Reuse the immutable artifact downloader and its cache invariants where possible. Give desktop packages their own typed size and destination limits. Stream bytes with the exact size and digest checks before discovery or activation. Mount DMGs read-only, verify the expected signed application bundle and host architecture, detach on every exit, and stage the verified app on the destination volume. On Linux use a managed user-owned application path and desktop entry. Validate availability of any required AppImage runtime on each supported OS family. Turn unsupported combinations into an explicit skipped result without a download.

Qualify same-version no-op, failed upgrade preserving the previous app, activation recovery, and ownership boundaries. A runtime requiring an administrator prompt, Gatekeeper bypass, or automatic model download does not qualify for the default profile.
