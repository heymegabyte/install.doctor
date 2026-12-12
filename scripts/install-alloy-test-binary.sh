#!/usr/bin/env bash
set -euo pipefail

destination="${1:?Usage: install-alloy-test-binary.sh <destination>}"
version=v1.21.3
case "$(uname -s):$(uname -m)" in
  Darwin:arm64) platform=darwin-arm64; digest=867865fd6b4f36dd4c5c8b35e3cccb5432dba466d44ab9d8261ee3cc2587b0eb ;;
  Darwin:x86_64) platform=darwin-amd64; digest=8e6da948a9e7d6973fa751d8e5331f1fb0dad5eaf82b82bc9e40c5db02ccd81b ;;
  Linux:x86_64) platform=linux-amd64; digest=50d23af2d0f98c00beac6ce9a365693e60f87fb76b6cad6fe1d161e80588af6d ;;
  Linux:aarch64) platform=linux-arm64; digest=ca2f383cc60491877b21aef50c54af6a198f6c861c2c4b80f41ec49ad73b1b93 ;;
  *) printf 'Unsupported Alloy test platform\n' >&2; exit 1 ;;
esac

member="alloy-$platform"
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
curl --proto '=https' --proto-redir '=https' --retry 2 --max-time 120 -fsSL \
  "https://github.com/grafana/alloy/releases/download/$version/$member.zip" -o "$scratch/alloy.zip"
printf '%s  %s\n' "$digest" "$scratch/alloy.zip" | shasum -a 256 -c >&2
unzip -p "$scratch/alloy.zip" "$member" > "$scratch/alloy"
chmod 0755 "$scratch/alloy"
reported=$("$scratch/alloy" --version)
grep -Fq "version $version " <<< "$reported"
install -m 0755 "$scratch/alloy" "$destination"
