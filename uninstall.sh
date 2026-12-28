#!/usr/bin/env bash
# Switches Agentic Workflow Headquarters off and removes its own files. Files it does not know are left where they are.
# --files-only removes the files without running the hermes command.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/installer/common.sh"
files_only=
case "${1:-}" in --files-only) files_only=1 ;; '') ;; *) die "usage: bash uninstall.sh [--files-only]" ;; esac

find_home
check_owned
inventory "$dst" # listed before anything changes

state="$(own_state)"
if [ "$state" = enabled ] || [ "$state" = unclear ]; then
  if [ -n "$files_only" ]; then echo "Agentic Workflow Headquarters is still listed as enabled in config.yaml. Once its files are gone Hermes cannot switch it off by name. To clear that: close Hermes, copy config.yaml somewhere safe, and under plugins: and enabled: remove the line - agentic-workflow-hq, or, in a list like [a, b], only that name. Keep the other names."
  else
    find_cli
    [ -n "$cli" ] || die "The hermes command was not found, so Agentic Workflow Headquarters cannot be switched off. Set HERMES_BIN to its full path, or use --files-only. Nothing was changed."
    run_cli -p default plugins disable "$plugin" || die "Hermes could not disable Agentic Workflow Headquarters. No files were removed."
    [ "$(plugin_state)" != enabled ] || die "Hermes reported success, but config.yaml still lists Agentic Workflow Headquarters as enabled. No files were removed."
  fi
fi

remove() { rm -f "$1" || die "UNINSTALL STOPPED HALFWAY. Could not remove $1. Run this again to remove the rest."; }
if exists "$desk"; then
  # Hermes's own note that this page belongs to the plugin.
  if [ -f "$desk/.hermes-package.json" ] && grep -Eq '"package"[[:space:]]*:[[:space:]]*"agentic-workflow-hq"' "$desk/.hermes-package.json"; then
    remove "${desk:?}/.hermes-package.json"
  fi
  remove "${desk:?}/plugin.js"
fi
for ((i = 0; i < ${#files[@]}; i++)); do
  if [ "${files[i]}" != plugin.yaml ] && is_ours "${files[i]}"; then remove "${dst:?}/${files[i]:?}"; fi
done
remove "${dst:?}/plugin.yaml" # last: as long as it is there, this can be run again
for folder in "$dst" "$desk"; do
  exists "$folder" || continue
  # Empty folders only, deepest first.
  find "$folder" -depth -type d -exec rmdir {} \; 2>/dev/null || true
  if exists "$folder"; then
    echo "Left in place, because Agentic Workflow Headquarters did not put it there:"
    find "$folder" -type f | sed 's/^/  /'
  fi
done
if exists "$h/agentic-workflow-hq-backups"; then
  echo "Backups are still there. They can hold keys from your config.yaml; delete them when you no longer need them:"
  echo "  $h/agentic-workflow-hq-backups"
fi
echo "Restart Hermes to finish."
echo UNINSTALL-DONE
