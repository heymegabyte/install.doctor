#!/usr/bin/env bash
set -euo pipefail

source_dir=$(cd "$(dirname "$0")/.." && pwd)
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
mkdir -p "$scratch/bin"
sed '/^{{/d' "$source_dir/home/dot_local/bin/executable_backup-dconf.tmpl" > "$scratch/backup"
bash -n "$scratch/backup"

export REAL_CP
REAL_CP=$(command -v cp)
cat > "$scratch/bin/cp" <<'EOF'
#!/usr/bin/env bash
[[ $SCENARIO != copy-fails ]] || exit 13
exec "$REAL_CP" "$@"
EOF
cat > "$scratch/bin/dconf" <<'EOF'
#!/usr/bin/env bash
touch "$PROFILE/dump-called"
printf 'new export\n'
[[ $SCENARIO != dump-fails ]]
EOF
printf '#!/usr/bin/env bash\nexit 0\n' > "$scratch/bin/gum"
printf '#!/usr/bin/env bash\nprintf "%%s\\n" "$2" > "$PROFILE/diff-path"\n' > "$scratch/bin/chezmoi"
chmod +x "$scratch/bin/"*

for scenario in ordinary symlink copy-fails dump-fails; do
  profile="$scratch/$scenario"
  mkdir -p "$profile/config/dconf" "$profile/tmp"
  settings="$profile/config/dconf/settings"
  if [[ $scenario == symlink ]]; then
    mkdir "$profile/linked-settings"
    ln -s "$profile/linked-settings" "$settings"
  else
    mkdir "$settings"
  fi
  export SCENARIO="$scenario" PROFILE="$profile"
  file="$settings/org.gnome.nautilus"
  printf 'prior export\n' > "$file"
  status=0
  PATH="$scratch/bin:$PATH" TMPDIR="$profile/tmp" XDG_CONFIG_HOME="$profile/config" \
    bash "$scratch/backup" || status=$?
  if [[ $scenario == *-fails ]]; then
    [[ $status != 0 && $(cat "$file") == 'prior export' ]]
  else
    [[ $status == 0 && $(cat "$file") == 'new export' ]]
    [[ $(cat "$profile/diff-path") == "$file" ]]
  fi
  if [[ $scenario == copy-fails ]]; then
    [[ ! -e $profile/dump-called ]]
  else
    copies=("$profile"/tmp/*/settings/org.gnome.nautilus)
    [[ ${#copies[@]} == 1 && $(cat "${copies[0]}") == 'prior export' ]]
    [[ ! -L $(dirname "${copies[0]}") ]]
  fi
  [[ -z $(find -L "$settings" -maxdepth 1 -name '.dconf-export.*' -print) ]]
  printf '%s passed\n' "$scenario"
done
