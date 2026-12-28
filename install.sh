#!/usr/bin/env bash
# Installs Agentic Workflow Headquarters into Hermes on Linux or macOS. If a step fails, the steps before it are taken back. That is not one single
# step: if the computer stops halfway, a part of the files can stay behind. Close Hermes first.
# --files-only copies the files without running the hermes command; you then switch the plugin on yourself.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/installer/common.sh"
files_only=
case "${1:-}" in --files-only) files_only=1 ;; '') ;; *) die "usage: bash install.sh [--files-only]" ;; esac

check_source
find_home
for path in "$dst" "$desk"; do
  if exists "$path"; then die "Something is already installed at $path. To update Agentic Workflow Headquarters, use update.sh. Nothing was changed."; fi
done
cli=
if [ -z "$files_only" ]; then
  find_cli
  [ -n "$cli" ] || die "The hermes command was not found. Set HERMES_BIN to its full path, or use --files-only. Nothing was changed."
  run_cli --version || die "The Hermes command does not work: $cli. Nothing was changed."
fi
state="$(own_state)"
[ "$state" != unclear ] || die "config.yaml has a plugins: section that these scripts cannot read. Nothing was changed. Write plugins:, enabled: and disabled: without quotes, each on its own line, with one - name on each line under them, then run install.sh again."

backup= placed= ran=
undo() {
  code=$?
  trap - EXIT
  set +e
  [ "$code" -ne 0 ] || code=1
  [ -n "$backup" ] || exit "$code"
  unplace
  other=
  if [ -n "$ran" ] && ! cmp -s "$backup/config.yaml" "$h/config.yaml"; then
    # The backup is never copied over the file: somebody else may have changed it too. Only our own line is taken out.
    got=1
    if [ "$state" = absent ]; then take_out_entry; got=$?; fi
    case "$got" in
      0) cmp -s "$backup/config.yaml" "$h/config.yaml" || other=taken ;;
      2) other=unsure ;;
      *) other=left ;;
    esac
    rm -f "${backup:?}/seen" "${backup:?}/part"
    [ "$other" = unsure ] || rm -f "${backup:?}/config.yaml.prepared"
  fi
  if [ "$other" = unsure ]; then
    echo "INSTALL FAILED. config.yaml may be incomplete: writing it did not finish. Do not start Hermes before you have looked at it." >&2
    echo "How it was before: $backup/config.yaml" >&2
    echo "What it was meant to become: $backup/config.yaml.prepared" >&2
  elif [ "$other" = left ]; then
    echo "INSTALL FAILED. config.yaml was left as it is now, because it cannot be proven what is safe to undo. How it was before: $backup/config.yaml" >&2
    echo "To take only Agentic Workflow Headquarters out of it: close Hermes, copy config.yaml somewhere safe, and under plugins: and enabled: remove the line - agentic-workflow-hq, or, in a list like [a, b], only that name. Keep the other names." >&2
    echo "If nothing is left under enabled:, write enabled: []" >&2
  elif [ -n "$other" ]; then
    echo "INSTALL FAILED. Only the setting of Agentic Workflow Headquarters was taken out of config.yaml, and other changes were kept. How it was before: $backup/config.yaml" >&2
  fi
  if [ -n "$other" ]; then echo "Do not copy the whole backup back over config.yaml: newer changes would be lost." >&2; fi
  if exists "$dst" || exists "$desk"; then
    echo "INSTALL FAILED, and not everything could be put back. Your config.yaml is saved in $backup" >&2
  elif [ -z "$other" ]; then
    drop_backup
    echo "INSTALL FAILED. Everything was put back as it was." >&2
  fi
  exit "$code"
}
trap undo EXIT
trap 'exit 130' INT TERM HUP

new_backup
cp -p "$h/config.yaml" "$backup/config.yaml"
chmod 600 "$backup/config.yaml"
cmp -s "$h/config.yaml" "$backup/config.yaml" || die "The backup of config.yaml does not match."
stage
place page "$desk"
place plugin "$dst"
check_installed
if [ -n "$cli" ] && [ "$state" != disabled ]; then
  ran=1
  run_cli -p default plugins enable "$plugin" || die "Hermes could not enable Agentic Workflow Headquarters."
  [ "$(plugin_state)" = enabled ] || die "Hermes reported success, but config.yaml does not list Agentic Workflow Headquarters as enabled."
fi
trap - EXIT INT TERM HUP
unstage

echo "Installed Agentic Workflow Headquarters $(version_of "$source_dir") in $h"
for f in $runtime_files; do echo "  plugins/$plugin/$f"; done
echo "  desktop-plugins/$plugin/plugin.js"
echo "config.yaml as it was before: $backup (it can hold keys; delete it once all is well)"
if [ "$state" = disabled ]; then echo "Agentic Workflow Headquarters is marked as disabled in your config.yaml, and stays that way. To switch it on: hermes -p default plugins enable agentic-workflow-hq"
elif [ -z "$cli" ]; then echo "NOT SWITCHED ON YET. Run: hermes -p default plugins enable agentic-workflow-hq"; fi
echo "Restart Hermes to load it."
echo INSTALL-DONE
