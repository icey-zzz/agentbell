#!/bin/sh
# Install a local Finder launcher. Keep the checkout in place so hooks and
# the desktop read the same code. No login item, daemon, or global install.
set -eu
umask 077
cd -P "$(dirname "$0")"
[ "$(uname -s)" = Darwin ] || { echo "AgentBell.app requires macOS." >&2; exit 1; }
[ -x ./AgentBell.command ] && [ -r ./icons/agentbell.png ] || exit 1
node_bin=$(command -v node || true)
for bin in /opt/homebrew/bin/node /usr/local/bin/node; do
  if [ ! -x "$node_bin" ] && [ -x "$bin" ]; then node_bin=$bin; fi
done
if [ ! -x "$node_bin" ] || ! "$node_bin" -e 'process.exit(Number(process.versions.node.split(".")[0])>=22?0:1)'; then
  echo 'Requires Node.js 22 or newer. 需要 Node.js 22 或更高版本。' >&2; exit 1
fi
case "${1-}" in
  '') dir="$HOME/Applications" ;;
  --directory) dir=${2:?Expected install directory} ;;
  *) echo 'Usage: ./Install.command [--directory PATH]' >&2; exit 1 ;;
esac
mkdir -p "$dir"
dir=$(cd "$dir" && pwd -P)
dest="$dir/AgentBell.app"
if [ -e "$dest" ] || [ -L "$dest" ]; then
  echo "The launcher already exists. Move it before reinstalling. 已存在 ${dest}，未覆盖。需要重装时请先移走旧版启动器。" >&2
  exit 1
fi
stage=$(mktemp -d "$dir/.agentbell-installer.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
bundle="$stage/AgentBell.app"
contents="$bundle/Contents"
helper="$contents/Helpers/AgentBell Panel.app/Contents"
make_bundle() {
  mkdir -p "$1/MacOS" "$1/Resources"
  cat > "$1/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>app.agentbell.$2</string>
<key>CFBundleName</key><string>$3</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleExecutable</key><string>AgentBell</string>
<key>CFBundleIconFile</key><string>Cat.icns</string>
<key>LSUIElement</key><true/>
<key>LSMultipleInstancesProhibited</key><true/>
</dict></plist>
PLIST
  /usr/bin/plutil -lint -s "$1/Info.plist"
}
make_bundle "$contents" launcher AgentBell
make_bundle "$helper" panel 'AgentBell Panel'
setdir="$stage/Cat.iconset"
mkdir "$setdir"
for n in 16 32 128 256 512; do
  /usr/bin/sips -z "$n" "$n" icons/agentbell.png --out "$setdir/icon_${n}x${n}.png" >/dev/null
  /usr/bin/sips -z "$((n*2))" "$((n*2))" icons/agentbell.png --out "$setdir/icon_${n}x${n}@2x.png" >/dev/null
done
/usr/bin/iconutil -c icns "$setdir" -o "$contents/Resources/Cat.icns"
cp "$contents/Resources/Cat.icns" "$helper/Resources/"
# Store local paths as symlinks, never as executable shell source.
ln -s "$PWD/AgentBell.command" "$helper/Resources/start"
ln -s "$node_bin" "$helper/Resources/node"
cat > "$helper/MacOS/AgentBell" <<'RUN'
#!/bin/sh
set -eu
cd -P "$(dirname "$0")/../Resources"
start=$(readlink start)
export PATH="$(dirname "$(readlink node)"):$PATH"
export AGENTBELL_FINDER=1
# Finder can launch shell bundles under Rosetta. Keep the JXA host native.
if /usr/bin/arch -arm64 /usr/bin/true 2>/dev/null; then
  exec /usr/bin/arch -arm64 /bin/sh "$start" --recent
fi
exec "$start" --recent
RUN
cat > "$contents/MacOS/AgentBell" <<'OPEN'
#!/bin/sh
set -eu
cd -P "$(dirname "$0")/../Helpers"
helper='AgentBell Panel.app'
if [ ! -x "$helper/Contents/Resources/start" ] || [ ! -x "$helper/Contents/Resources/node" ]; then
  /usr/bin/osascript -e 'display alert "AgentBell" message "Missing launcher script or Node.js. Move the old launcher and rerun Install.command. 找不到启动脚本或 Node.js。请移走旧启动器，在 AgentBell 项目目录重新运行 Install.command。"'
  exit 1
fi
# A user-initiated reopen only signals the running panel. Never send a
# conversation ID, command, or path via the preferences domain.
/usr/bin/defaults write app.agentbell.desktop openRequest -string "$(/usr/bin/uuidgen)"
exec /usr/bin/open -g "$helper"
OPEN
chmod 755 "$contents/MacOS/AgentBell" "$helper/MacOS/AgentBell"
mv -n "$bundle" "$dir/"
[ ! -d "$bundle" ] || exit 1
echo "Double-click AgentBell.app to open recent sessions. Keep the project folder in place."
echo "双击 ${dest} 打开或唤回近期会话。请保留 AgentBell 项目目录。"
# Show the installed cat after a double-click install. Leave the first launch
# (and any access to local sessions) to the user. Custom installs stay headless.
if [ "$#" -eq 0 ] && [ -t 1 ]; then
  /usr/bin/open -R "$dest" || echo "Open ~/Applications in Finder. 请在访达打开 ~/Applications。"
fi
