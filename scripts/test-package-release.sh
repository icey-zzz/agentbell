#!/bin/sh
# Exercise the downloadable package in isolation. No app or agent is started.
set -eu
export PATH=/usr/bin:/bin
unset CDPATH UNZIP UNZIPOPT
cd -P "$(dirname "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/agentbell-package.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM
version=v0.0.0-test.1
archive="AgentBell-$version.zip"
sh scripts/package-release.sh "$version" "$work/first run"
(
  cd "$work/first run"
  shasum -a 256 -c SHA256SUMS.txt
  unzip -q "$archive"
)
cd "$work/first run/AgentBell"
for script in AgentBell.command Demo.command Install.command; do
  test -x "$script"
  /bin/sh -n "$script"
done
for file in native-i18n.js shared-i18n.js web-i18n.js index.html icons/NOTICE.md; do
  test -s "$file"
done

# Do not let stray local records, adapters, screenshots or other scripts into a release.
mkdir .agentbell
touch .agentbell/signals.jsonl .env adapters/local.json docs/index.html icons/extra.png scratch.js
chmod 644 Demo.command
sh scripts/package-release.sh "$version" "$work/second"
cmp "../$archive" "$work/second/$archive"
if sh scripts/package-release.sh "$version" "$work/second" 2>/dev/null; then exit 1; fi
mv engine.js original.js
ln -s original.js engine.js
if sh scripts/package-release.sh "$version" "$work/linked" 2>/dev/null; then exit 1; fi
test ! -e "$work/linked/$archive"
echo 'PASS release contents, permissions, checksum, reproducibility and input guards'
