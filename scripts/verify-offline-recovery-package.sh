#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C

if [[ $# != 3 || ! ${2-} =~ ^[0-9a-f]{64}$ || ! ${3-} =~ ^[0-9a-f]{64}$ ]]; then
  printf '%s\n' 'Usage: verify-offline-recovery-package.sh PACKAGE_DIR IDENTITY_SHA256 CATALOG_SHA256' >&2
  exit 2
fi

if command -v sha256sum >/dev/null 2>&1; then
  checksum=(sha256sum)
else
  checksum=(shasum -a 256)
fi

verify_file() {
  local file=$1 expected=$2 actual
  if [[ ! -f "$file" || -L "$file" || ! -s "$file" ]] ||
     ! actual=$("${checksum[@]}" 2>/dev/null < "$file") ||
     [[ ${actual%% *} != "$expected" ]]; then
    printf 'Encrypted recovery file failed verification: %s\n' "${file##*/}" >&2
    return 1
  fi
}

verify_file "$1/identity.age" "$2"
verify_file "$1/catalog.age" "$3"
printf '%s\n' 'Both encrypted recovery files match the expected SHA-256 digests.'
