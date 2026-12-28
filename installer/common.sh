# Shared by install.sh, update.sh and uninstall.sh. Works with the bash 3.2 and BSD tools of macOS.
# installer/common.ps1 is the same thing for Windows: a fix here goes there too.
# Every removal names its folder as ${name:?}, so an empty variable stops the script instead of widening the path.

plugin=agentic-workflow-hq
# The only files that are ever installed.
runtime_files="__init__.py plugin.yaml dashboard/manifest.json dashboard/plugin_api.py desktop/plugin.js skills/agentic-brain/SKILL.md"
# Files that version 1.0.0 also copied. Update and uninstall clear them away.
old_files="tests/fixtures.py tests/serve.py tests/test_api.py tests/test_fixtures.py"
source_dir="$here/$plugin"

die() { printf '%s\n' "$*" >&2; exit 1; }
exists() { [ -e "$1" ] || [ -L "$1" ]; }

case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) die "On Windows, use the .ps1 scripts in PowerShell." ;; esac

plain_dir() {
  [ ! -L "$1" ] || die "This is a link to another place, so it is left alone: $1"
  [ -d "$1" ] || die "Expected a folder here: $1"
}
plain_file() {
  [ ! -L "$1" ] || die "This is a link to another place, so it is left alone: $1"
  [ -f "$1" ] || die "Expected a file here: $1"
}
plain_tree() {
  odd="$(find "$1" ! -type d ! -type f -print)" || die "Could not look at everything in $1. Nothing was changed."
  [ -z "$odd" ] || die "This is a link or a special file, so it is left alone: $(printf '%s\n' "$odd" | sed -n 1p)"
}

find_home() {
  h="${HERMES_HOME:-$HOME/.hermes${HERMES_DATA_DIR_SUFFIX:-}}"
  case "$h" in
    //*|*/../*|*/..) die "The Hermes home must be a full path on a local drive: $h" ;;
    /*) ;;
    *) die "The Hermes home must be a full path on a local drive: $h" ;;
  esac
  while [ "$h" != / ] && [ "${h%/}" != "$h" ]; do h="${h%/}"; done
  # A named profile lives in <root>/profiles/<name>; plugins live in the root.
  up="$(dirname "$h")"
  if [ "$(basename "$up")" = profiles ] && [ -f "$(dirname "$up")/config.yaml" ]; then h="$(dirname "$up")"; fi
  exists "$h" || die "Hermes home not found: $h (start Hermes once, or set HERMES_HOME if yours is elsewhere)"
  plain_dir "$h"
  # Network mounts show up as server:/path or //server/path.
  mount_line="$(df -P "$h" | tail -n 1)"
  if printf '%s\n' "$mount_line" | grep -Eq '^(//|[^ /]*:/)'; then die "The Hermes home is on a network drive, which is not supported: $h"; fi
  exists "$h/config.yaml" || die "No config.yaml in $h. Start Hermes once, or set HERMES_HOME to the right folder."
  plain_file "$h/config.yaml"
  for name in plugins desktop-plugins agentic-workflow-hq-backups; do
    if exists "$h/$name"; then plain_dir "$h/$name"; fi
  done
  dst="$h/plugins/$plugin"
  desk="$h/desktop-plugins/$plugin"
}

find_cli() {
  # HERMES_BIN, then the one that belongs to this home, then PATH. Empty when there is none.
  if [ -n "${HERMES_BIN:-}" ]; then
    { [ -f "$HERMES_BIN" ] && [ -x "$HERMES_BIN" ]; } || die "HERMES_BIN is not a program: $HERMES_BIN"
    cli="$HERMES_BIN"
  elif [ -f "$h/bin/hermes" ] && [ -x "$h/bin/hermes" ]; then cli="$h/bin/hermes"
  else cli="$(type -P hermes || true)"; fi
}
run_cli() { HERMES_HOME="$h" "$cli" "$@" </dev/null; }

plugin_state() {
  # enabled, disabled, absent or unclear, from the plugins: section of config.yaml. A [..] list is only read when it is simple
  # names and then at most a comment; any other one is unclear.
  # plugin_state [name] [file]
  LC_ALL=C awk -v want="${1:-$plugin}" '
    NR == 1 { sub(/^\357\273\277/, "") }
    function bare(v) { sub(/[ \t]+#.*$/, "", v); gsub(/^[ \t]+|[ \t\r]+$/, "", v); gsub(/^["\047]|["\047]$/, "", v); return v }
    /^[ \t\r]*(#|$)/ { next }
    /^[^ \t]/ { inside = ($0 ~ /^plugins:[ \t\r]*(#.*)?$/); list = ""; key = -1; next }
    !inside { next }
    { match($0, /^[ \t]+/); indent = RLENGTH; text = substr($0, RLENGTH + 1) }
    text ~ /^-[ \t]/ { if (list != "" && indent >= key && bare(substr(text, 2)) == want) seen[list] = 1; next }
    { if (key < 0) key = indent; if (indent > key) next; list = "" }
    text ~ /^(enabled|disabled):/ {
      list = text; sub(/:.*/, "", list); rest = text; sub(/^[^:]*:[ \t]*/, "", rest)
      if (rest ~ /^\[/) {
        if (rest ~ /^\[ *(([A-Za-z0-9_.\/-]+|"[^\]\[,"\047#\\]*"|\047[^\]\[,"\047#]*\047)( *, *([A-Za-z0-9_.\/-]+|"[^\]\[,"\047#\\]*"|\047[^\]\[,"\047#]*\047))* *,? *)?\]([ \t]+#.*)?[ \t\r]*$/) {
          sub(/^\[/, "", rest); sub(/\].*$/, "", rest); n = split(rest, a, ","); for (i = 1; i <= n; i++) if (bare(a[i]) == want) seen[list] = 1
        } else odd = 1
        list = "" }
    }
    END { print seen["disabled"] ? "disabled" : odd ? "unclear" : seen["enabled"] ? "enabled" : "absent" }' "${2:-$h/config.yaml}"
}

plugins_unclear() {
  # Says "unclear" when the plugins: section is written in a way that plugin_state cannot be trusted with.
  # [..] lists are judged by plugin_state itself.
  LC_ALL=C awk '
    NR == 1 { sub(/^\357\273\277/, "") }
    { sub(/\r$/, "") }
    /^[ \t]*(#|$)/ { next }
    /^[^ \t]/ {
      inside = 0; key = -1
      if ($0 ~ /^["\047]?plugins["\047]?[ \t]*:/) {
        if (tops++) odd = 1  # written twice: YAML goes by the last one
        if ($0 ~ /^plugins:[ \t]*(#.*)?$/) inside = 1
        else if ($0 !~ /^plugins:[ \t]*([{][}]|null|~)[ \t]*(#.*)?$/) odd = 1 }
      next }
    !inside { next }
    /^ *\t/ { odd = 1 }
    { match($0, /^ */); indent = RLENGTH; text = substr($0, RLENGTH + 1) }
    text ~ /^-/ { next }
    { if (key < 0) key = indent; if (indent > key) next }
    text ~ /^["\047](enabled|disabled)/ { odd = 1 }
    text ~ /^enabled[ \t]*:/ && on++ { odd = 1 }
    text ~ /^disabled[ \t]*:/ && off++ { odd = 1 }
    text ~ /^(enabled|disabled)[ \t]*:/ && text !~ /^(enabled|disabled):[ \t]*(\[.*|null|~)?[ \t]*(#.*)?$/ { odd = 1 }
    END { if (odd) print "unclear" }' "$h/config.yaml"
}

own_state() {
  # plugin_state, but "unclear" when the plugins: section cannot be read and the file names this plugin: it may say it is off.
  # A file without the name cannot say that, so an odd section there does not stop anything.
  local state odd
  state="$(plugin_state)" || return 1
  odd="$(plugins_unclear)" || return 1
  if [ "$state" != disabled ] && [ -n "$odd" ] && grep -Fq "$plugin" "$h/config.yaml"; then echo unclear; else echo "$state"; fi
}

new_backup() {
  # Only you can open it: config.yaml can hold keys.
  mkdir -p "$h/agentic-workflow-hq-backups"
  chmod 700 "$h/agentic-workflow-hq-backups"
  made="$h/agentic-workflow-hq-backups/$(date +%Y%m%d-%H%M%S)-$$"
  mkdir -m 700 "$made"
  case "$(ls -ld "$made")" in drwx------*) ;; *) rmdir "$made"; die "Others can open the backup folder, so nothing was saved or changed: $made" ;; esac
  backup="$made"
}

copy_checked() {
  mkdir -p "$(dirname "$2")"
  cp "$1" "$2"
  cmp -s "$1" "$2" || die "The copy does not match the original: $2"
}

stage() {
  # This version, copied and checked inside the backup folder first.
  for f in $runtime_files; do copy_checked "$source_dir/$f" "$backup/new/plugin/$f"; done
  copy_checked "$source_dir/desktop/plugin.js" "$backup/new/page/plugin.js"
  chmod -R u+rwX,go+rX,go-w "$backup/new"
}
unstage() { rm -rf "${backup:?}/new"; }
drop_backup() { rm -rf "${backup:?}"; }

place() {
  # place plugin|page <final folder>. mkdir fails if it exists by now, so nothing is ever merged.
  mkdir -p "$(dirname "$2")"
  mkdir "$2"
  placed="$placed $1"
  # Each file is checked. plugin.yaml goes last: without it a folder does not count as Agentic Workflow Headquarters, so a copy that was cut
  # off halfway is never taken for a finished one.
  inventory "$backup/new/$1"
  last=
  for ((i = 0; i < ${#files[@]}; i++)); do
    if [ "${files[i]}" = plugin.yaml ]; then last=1; else copy_checked "$backup/new/$1/${files[i]}" "$2/${files[i]}"; fi
  done
  if [ -n "$last" ]; then copy_checked "$backup/new/$1/plugin.yaml" "$2/plugin.yaml"; fi
}
unplace() {
  # Only what this run put there itself.
  case "$placed" in *plugin*) rm -rf "${dst:?}" ;; esac
  case "$placed" in *page*) rm -rf "${desk:?}" ;; esac
}

is_plugin() { [ -f "$1/plugin.yaml" ] && grep -Eq "^name:[[:space:]]*[\"']?agentic-workflow-hq[\"']?[[:space:]]*\$" "$1/plugin.yaml"; }
is_page() { [ -f "$1/plugin.js" ] && grep -Eq "^[[:space:]]*id: 'agentic-workflow-hq',[[:space:]]*\$" "$1/plugin.js"; }
version_of() { sed -n 's/^version:[[:space:]]*\([^[:space:]]*\).*/\1/p' "$1/plugin.yaml" | head -n 1; }

check_source() {
  for f in $runtime_files; do plain_file "$source_dir/$f"; done
  is_plugin "$source_dir" || die "This is not a complete Agentic Workflow Headquarters download: $source_dir"
}

check_owned() {
  # Both installed folders are ordinary folders and really Agentic Workflow Headquarters's.
  # An update that was cut off (power, kill -9) cannot put anything back by itself.
  hint= saved=
  for path in "$h"/agentic-workflow-hq-backups/*/old-plugin; do if [ -d "$path" ]; then saved="$(dirname "$path")"; fi; done
  [ -z "$saved" ] || hint="
If an update was cut off: the version you had is in $saved. Move old-plugin back to $dst and old-page, if it is there, back to $desk (first move away what is there now), then run the update again."
  exists "$dst" || die "Agentic Workflow Headquarters is not installed at $dst. Nothing was changed.$hint"
  plain_dir "$dst"
  plain_tree "$dst" # before anything in it is read
  is_plugin "$dst" || die "This folder is not Agentic Workflow Headquarters, or not all of it, so it is left alone: $dst$hint"
  if exists "$desk"; then
    plain_dir "$desk"
    plain_tree "$desk"
    if exists "$desk/plugin.js"; then is_page "$desk" || die "This folder is not Agentic Workflow Headquarters's page, so it is left alone: $desk"; fi
  fi
}

is_ours() {
  case " $runtime_files $old_files " in *" $1 "*) return 0 ;; esac
  case "/$1" in */__pycache__/*.pyc) return 0 ;; esac
  return 1
}

files=()
inventory() {
  # Fills `files` with every file's path inside the folder. Any file name works. Stops if a part could not be read:
  # the end mark (no path starts with //) only comes when find itself was content.
  files=()
  complete=
  while IFS= read -r -d '' path; do
    if [ "$path" = //end ]; then complete=1; else files[${#files[@]}]="${path#"$1"/}"; fi
  done < <(find "$1" -type f -print0 && printf '//end\0')
  [ -n "$complete" ] || die "Could not look at every file in $1."
}

check_kept() {
  # check_kept <old folder> <new folder> <path inside>
  cmp -s "$1/$3" "$2/$3" || die "Your own file did not come along: $3"
}

take_out_entry() {
  # Takes our one line out of plugins.enabled and leaves every other byte.
  # Returns 0: done. 1: nothing written, as it cannot be proven. 2: config.yaml may be incomplete.
  # Every step is checked by hand: the caller runs this with set -e off.
  local seen="$backup/seen" edited="$backup/config.yaml.prepared" found line key indent was cr want after
  cp "$h/config.yaml" "$seen" || return 1
  # Prints: our line, the enabled: line if the list is empty without us (else 0), and that line's indent.
  found="$(LC_ALL=C awk -v want="$plugin" '
    function bare(v) { sub(/[ \t]+#.*$/, "", v); gsub(/^[ \t]+|[ \t]+$/, "", v); gsub(/^["\047]|["\047]$/, "", v); return v }
    BEGIN { key = item = -1 }
    NR == 1 { sub(/^\357\273\277/, "") }
    { sub(/\r$/, "") }
    /^[ \t]*(#|$)/ { next }
    /^[^ \t]/ {
      inside = 0; list = ""; key = -1
      if ($0 ~ /^["\047]?plugins["\047]?[ \t]*:/) { if ($0 ~ /^plugins:[ \t]*(#.*)?$/) { inside = 1; top++ } else bad = 1 }
      next }
    !inside { next }
    /\t/ { bad = 1 }
    { match($0, /^ */); indent = RLENGTH; text = substr($0, RLENGTH + 1); if (key < 0) key = indent; if (indent < key) bad = 1 }
    text ~ /^-( |$)/ {
      if (list == "") next
      v = bare(substr(text, 2))
      if (list == "disabled") { if (v == want) bad = 1; next }
      if (item < 0) item = indent
      if (indent != item || v !~ /^[A-Za-z0-9_.\/-]+$/) bad = 1
      if (v == want) { ours++; at = NR } else others++
      next }
    indent > key { if (list != "") bad = 1; next }
    { list = "" }
    text ~ /^["\047](enabled|disabled)/ { bad = 1 }
    text ~ /^(enabled|disabled):/ {
      name = text; sub(/:.*/, "", name); rest = text; sub(/^[^:]*:/, "", rest); rest = bare(rest); keys[name]++
      if (rest == "") { list = name; if (name == "enabled") { keyline = NR; keyindent = indent } }
      else if (name == "enabled" || rest !~ /^\[.*\]$/) bad = 1
      else { gsub(/^\[|\]$/, "", rest); n = split(rest, a, ","); for (i = 1; i <= n; i++) if (bare(a[i]) == want) bad = 1 } }
    END {
      if (bad || top != 1 || keys["enabled"] != 1 || keys["disabled"] > 1 || ours != 1) exit 1
      print at, (others ? 0 : keyline), keyindent + 0 }' "$seen")" || return 1
  read -r line key indent <<< "$found" || return 1
  was= cr=
  if [ "$key" -gt 0 ]; then
    # The list is empty without us. The backup has to show how it was: [] (that line comes back), or already empty.
    # A comment on the line as it is now, other than the old one, is somebody's newer text.
    was="$(LC_ALL=C awk -v key="$key" -v indent="$indent" '
      function after(v) { sub(/^[^:]*:/, "", v); gsub(/^[ \t]+|[ \t]+$/, "", v); return v }
      { sub(/\r$/, "") }
      FNR == 1 { sub(/^\357\273\277/, "") }
      FNR == NR { if (FNR == key) now = after($0); next }
      /^[ \t]*(#|$)/ { next }
      /^[^ \t]/ {
        inside = under = 0
        if ($0 ~ /^["\047]?plugins["\047]?[ \t]*:/) { top++; child = -1; if ($0 ~ /^plugins:[ \t]*(#.*)?$/) inside = 1; else bad = 1 }
        next }
      !inside { next }
      { match($0, /^ */); i = RLENGTH; text = substr($0, RLENGTH + 1); if (child < 0) child = i }
      under { if (i > indent || (i == indent && text ~ /^-/)) more = 1; under = 0 }
      i == child && text ~ /^enabled:/ { n++; header = $0; rest = after($0); under = 1 }
      END {
        if (bad || top != 1 || n != 1 || child != indent) exit 1
        if (rest ~ /^(#.*)?$/) exit (more ? 1 : 0)
        if (rest !~ /^\[\][ \t]*(#.*)?$/) exit 1
        sub(/^\[\][ \t]*/, "", rest)
        if (now != "" && now != rest) exit 1
        print header }' "$seen" "$backup/config.yaml")" || return 1
  fi
  # head and tail keep every byte, also a last line without an end. No pipes, so no failure can hide.
  if [ -n "$was" ]; then
    if LC_ALL=C awk -v k="$key" 'NR == k { exit ($0 !~ /\r$/) }' "$seen"; then cr=$'\r'; fi
    head -n $((line - 1)) "$seen" > "$backup/part" || return 1
    { head -n $((key - 1)) "$seen" && printf '%s\n' "$was$cr" && tail -n +$((key + 1)) "$backup/part" && tail -n +$((line + 1)) "$seen"; } > "$edited" || return 1
  else
    key=0
    { head -n $((line - 1)) "$seen" && tail -n +$((line + 1)) "$seen"; } > "$edited" || return 1
  fi
  # The whole result, checked before it goes anywhere: every line, the number of bytes, and that the plugin is off in it.
  WAS="$was$cr" LC_ALL=C awk -v gone="$line" -v key="$key" '
    FNR == NR { if (FNR != gone) want[++n] = (FNR == key ? ENVIRON["WAS"] : $0); next }
    ($0 "") != (want[++m] "") { bad = 1 }
    END { exit (bad || m != n) }' "$seen" "$edited" || return 1
  upto() { head -n "$1" "$seen" | wc -c; }
  want=$(($(wc -c < "$seen") - $(upto "$line") + $(upto $((line - 1))))) || return 1
  if [ -n "$was" ]; then want=$((want + $(printf '%s\n' "$was$cr" | wc -c) - $(upto "$key") + $(upto $((key - 1))))) || return 1; fi
  [ "$(($(wc -c < "$edited")))" -eq "$want" ] || return 1
  after="$(plugin_state "$plugin" "$edited")" || return 1
  case "$after" in absent|disabled) ;; *) return 1 ;; esac
  # Looked at again. A change in the instant between looking and writing can still be lost.
  cmp -s "$seen" "$h/config.yaml" || return 1
  cat "$edited" > "$h/config.yaml" # written in place, so the mode stays
  if cmp -s "$edited" "$h/config.yaml"; then return 0; fi
  if cmp -s "$seen" "$h/config.yaml"; then return 1; fi
  return 2
}

check_installed() {
  for f in $runtime_files; do cmp -s "$source_dir/$f" "$dst/$f" || die "The installed file does not match: $f"; done
  cmp -s "$source_dir/desktop/plugin.js" "$desk/plugin.js" || die "The installed page does not match."
}
