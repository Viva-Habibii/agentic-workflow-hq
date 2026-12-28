#!/usr/bin/env bash
# Replaces an installed Agentic Workflow Headquarters with this version. The old one is kept as a backup, and comes back if a step fails.
# That is not one single step: if the computer stops halfway, run this again and it says where the old version is.
# config.yaml is not touched, so it is not in this backup. Close Hermes first.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
. "$here/installer/common.sh"
[ $# -eq 0 ] || die "usage: bash update.sh"

check_source
find_home
check_owned
from="$(version_of "$dst")"
backup= placed=
undo() {
  code=$?
  trap - EXIT
  set +e
  [ "$code" -ne 0 ] || code=1
  [ -n "$backup" ] || exit "$code"
  unplace
  back=1
  # Looks at what is there, not only at what was noted, in case it stopped in between.
  if [ -d "$backup/old-page" ]; then { ! exists "$desk" && mv "$backup/old-page" "$desk"; } || back=; fi
  if [ -d "$backup/old-plugin" ]; then { ! exists "$dst" && mv "$backup/old-plugin" "$dst"; } || back=; fi
  if [ -n "$back" ]; then
    drop_backup
    echo "UPDATE FAILED. The version you had is back in place." >&2
  else
    echo "UPDATE FAILED, and the old version could not be put back by itself. It is safe in $backup" >&2
  fi
  exit "$code"
}
trap undo EXIT
trap 'exit 130' INT TERM HUP

new_backup
stage
# Files you added yourself come along.
inventory "$dst"
for ((i = 0; i < ${#files[@]}; i++)); do
  if ! is_ours "${files[i]}"; then copy_checked "$dst/${files[i]}" "$backup/new/plugin/${files[i]}"; fi
done
if exists "$desk"; then
  inventory "$desk"
  for ((i = 0; i < ${#files[@]}; i++)); do
    if [ "${files[i]}" != plugin.js ]; then copy_checked "$desk/${files[i]}" "$backup/new/page/${files[i]}"; fi
  done
fi

# Each old folder leaves in one move, the plugin first. Then the new page goes in, and the plugin last.
mv "$dst" "$backup/old-plugin"
if exists "$desk"; then mv "$desk" "$backup/old-page"; fi
place page "$desk"
place plugin "$dst"
check_installed
# Looked up again in the old folders, so a file that was added in the meantime counts as well.
kept=
inventory "$backup/old-plugin"
for ((i = 0; i < ${#files[@]}; i++)); do
  if ! is_ours "${files[i]}"; then check_kept "$backup/old-plugin" "$dst" "${files[i]}"; kept="$kept  ${files[i]}
"; fi
done
kept_page=
if [ -d "$backup/old-page" ]; then
  inventory "$backup/old-page"
  for ((i = 0; i < ${#files[@]}; i++)); do
    if [ "${files[i]}" != plugin.js ]; then check_kept "$backup/old-page" "$desk" "${files[i]}"; kept_page="$kept_page  ${files[i]}
"; fi
  done
fi
trap - EXIT INT TERM HUP
unstage

echo "Updated Agentic Workflow Headquarters from ${from:-unknown} to $(version_of "$source_dir") in $h"
if [ -n "$kept" ]; then printf 'Your own files in the plugin folder were kept:\n%s' "$kept"; fi
if [ -n "$kept_page" ]; then printf 'Other files in the page folder were kept:\n%s' "$kept_page"; fi
echo "The old version is saved in $backup (old-plugin and old-page; config.yaml is not in it, because an update does not change it)"
echo "In config.yaml the plugin is: $(own_state) (unchanged)"
echo "Restart Hermes to load the new version. Until then the old one keeps running."
echo UPDATE-DONE
