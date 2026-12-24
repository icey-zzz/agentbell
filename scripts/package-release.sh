#!/bin/sh
# sh scripts/package-release.sh v0.6.0-alpha.1 /path/to/fresh-output
set -eu
umask 077
export PATH=/usr/bin:/bin LC_ALL=C TZ=UTC COPYFILE_DISABLE=1
unset CDPATH ZIP ZIPOPT UNZIP UNZIPOPT ZIPINFO ZIPINFOOPT

fail() { printf '%s\n' "$1" >&2; exit 1; }
[ "$#" -eq 2 ] || fail 'Usage: package-release.sh VERSION OUTPUT_DIRECTORY'
case "$1" in *[!a-zA-Z0-9.-]*) fail 'Invalid release version' ;; esac
printf '%s\n' "$1" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+(-[A-Za-z0-9.-]+)?$' ||
  fail 'Expected a version such as v0.6.0-alpha.1'
archive="AgentBell-$1.zip"
case "$2" in
  '') fail 'Missing output directory' ;;
  /*) out=$2 ;;
  *) out=$PWD/$2 ;;
esac
mkdir -p "$out"
out=$(cd -P "$out" && pwd -P)
for asset in "$archive" SHA256SUMS.txt; do
  if [ -e "$out/$asset" ] || [ -L "$out/$asset" ]; then
    fail "Refusing to overwrite $out/$asset"
  fi
done

cd -P "$(dirname "$0")/.."
stage=$(mktemp -d "$out/.agentbell-release.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
trap 'exit 1' HUP INT TERM

# Never recurse over a checkout. Reject symlinked files and source directories.
for file in LICENSE README.md README.zh-CN.md VALIDATION.md CONTRIBUTING.md \
  AgentBell.command Demo.command Install.command \
  agentbell.cjs adapters.cjs current.cjs focus.cjs generic.cjs hook.cjs pi.cjs \
  private.cjs settings.cjs titles.cjs adapters/example.json \
  engine.js desktop.js cases.js menu-model.js island-model.js island-mac.js macos.js \
  index.html app.js style.css alerts.js shared-i18n.js native-i18n.js web-i18n.js \
  icons/NOTICE.md icons/agentbell.svg icons/agentbell.png icons/left.png icons/right.png \
  icons/antigravity.png icons/claude.png icons/codex.png icons/gemini.png icons/pi.png icons/trae.png \
  docs/adapters.md docs/dashboard.png docs/island.png docs/list-settings.png docs/waiting.png docs/menu-en.png \
  test.cjs integration.test.cjs web-alerts.test.cjs native-i18n.test.cjs web-i18n.test.cjs \
  scripts/package-release.sh scripts/test-package-release.sh
do
  if [ "$file" = docs/menu-en.png ] && [ ! -e "$file" ] && [ ! -L "$file" ]; then continue; fi
  [ ! -L "${file%/*}" ] && [ ! -L "$file" ] && [ -f "$file" ] && [ -s "$file" ] ||
    fail "Missing, empty or linked release file: $file"
  target="$stage/AgentBell/$file"
  mkdir -p "${target%/*}"
  cat "$file" > "$target"
  case "$file" in *.command|*.sh) chmod 755 "$target" ;; *) chmod 644 "$target" ;; esac
  # Fixed ZIP timestamps and no extra attributes keep machine metadata out.
  touch -t 198001010000 "$target"
  printf 'AgentBell/%s\n' "$file" >> "$stage/files"
done

(
  cd "$stage"
  zip -qX "$archive" -@ < files
  unzip -tq "$archive"
  unzip -Z1 "$archive" > contents
  cmp files contents
  shasum -a 256 "$archive" > SHA256SUMS.txt
)
for asset in "$archive" SHA256SUMS.txt; do
  mv -n "$stage/$asset" "$out/"
  [ ! -e "$stage/$asset" ] || fail "Output changed during packaging: $out/$asset"
  printf '%s\n' "$out/$asset"
done
