#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
chezmoi_binary=$(command -v chezmoi)
fixture_home=$(mktemp -d)
trap 'rmdir "$fixture_home"' EXIT
env -i PATH=/usr/bin:/bin HOME="$fixture_home" XDG_CONFIG_HOME="$fixture_home/.config" \
  "$chezmoi_binary" --config "$root/scripts/fixtures/chezmoi-unprovisioned.toml" \
  --override-data '{"chezmoi":{"hostname":"install-doctor-fixture"}}' \
  -S "$root/home" execute-template
