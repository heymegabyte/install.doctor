#!/usr/bin/env bash
set -euo pipefail

destination="${1:?Usage: install-structural-test-tools.sh <directory>}"
mkdir -p "$destination"
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
chezmoi_version=2.70.4
uv_version=0.13.7
case "$(uname -s):$(uname -m)" in
  Darwin:arm64)
    chezmoi_platform=darwin_arm64; uv_platform=aarch64-apple-darwin
    chezmoi_digest=0093fa436e9ccccf423323315c0146f6dc77985294bd845cee1f3cf3f63eeb0f
    uv_digest=81b811b57e4624df7ed3aac148e0359100d9962f3d9dce00aec533dc2e086731 ;;
  Darwin:x86_64)
    chezmoi_platform=darwin_amd64; uv_platform=x86_64-apple-darwin
    chezmoi_digest=df605c409f16ff9ce002bd2690755c4c0aa6357ca4a065ed2f3cc7936a9f448e
    uv_digest=20c47e4c1f630b8abaff8c291fa9b9aa300fef92c4fbff95adf198b55287cda7 ;;
  Linux:x86_64)
    chezmoi_platform=linux_amd64; uv_platform=x86_64-unknown-linux-gnu
    chezmoi_digest=7382f585d35647ebb492bd6345466e7f35564068b78285bb029cb2f35056ecf4
    uv_digest=c5221ff41b7892bfc223543883600125f6a47fe845093e0f5bdff4f359196d83 ;;
  *) printf 'Unsupported structural test platform\n' >&2; exit 1 ;;
esac

download() {
  curl --proto '=https' --proto-redir '=https' --retry 2 --max-time 120 -fsSL "$1" -o "$scratch/archive"
  printf '%s  %s\n' "$2" "$scratch/archive" | shasum -a 256 -c
}

download "https://github.com/twpayne/chezmoi/releases/download/v$chezmoi_version/chezmoi_${chezmoi_version}_$chezmoi_platform.tar.gz" "$chezmoi_digest"
tar -xOzf "$scratch/archive" chezmoi > "$scratch/chezmoi"
download "https://github.com/astral-sh/uv/releases/download/$uv_version/uv-$uv_platform.tar.gz" "$uv_digest"
for binary in uv uvx; do
  tar -xOzf "$scratch/archive" "uv-$uv_platform/$binary" > "$scratch/$binary"
done
for binary in chezmoi uv uvx; do
  install -m 0755 "$scratch/$binary" "$destination/$binary"
done
