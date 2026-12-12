#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
fixture="$(mktemp -d)"
trap 'rm -rf "$fixture"' EXIT
mkdir -p "$fixture/bin"
printf '%s\n' '#!/usr/bin/env sh' 'printf "%s\\n" fixture-weather-key' >"$fixture/bin/get-secret"
chmod 0700 "$fixture/bin/get-secret"
printf '%s\n' '[data.user]' 'weatherZipCode = "00000"' >"$fixture/chezmoi.toml"

rendered_key="$({
  PATH="$fixture/bin:$PATH" OPENWEATHERMAP_API_KEY=fixture-environment-key \
    chezmoi --config "$fixture/chezmoi.toml" execute-template <"$repo_root/home/dot_config/wego/private_wegorc.tmpl"
} | awk -F= '$1 == "owm-api-key" { print substr($0, index($0, "=") + 1); exit }')"

if [ "$(uname -s)" = Darwin ]; then
  test "$rendered_key" = fixture-weather-key
else
  test "$rendered_key" = fixture-environment-key
fi
printf '%s\n' 'wego-infisical-secret: PASS'
