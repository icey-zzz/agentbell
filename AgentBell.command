#!/bin/sh
# Run plain JavaScript in the built-in macOS script host. No install or build.
set -eu
case "${1-}" in
  ''|--demo|--self-test|--timing-test) ;;
  *) echo 'Usage: ./AgentBell.command [--demo | --self-test | --timing-test]' >&2; exit 2 ;;
esac
if [ "$(uname -s)" != Darwin ]; then
  echo 'The menu bar needs macOS. Open index.html for the browser dashboard.' >&2
  exit 1
fi
cd -P "$(dirname "$0")"
if [ "${1-}" != --self-test ] && [ "${1-}" != --timing-test ]; then
  echo 'AgentBell · 点击菜单栏的铃铛查看会话。保留这个窗口，选择「退出 AgentBell」或按 Ctrl+C 结束。'
fi
node_bin=$(command -v node || true)
if [ -z "$node_bin" ]; then
  for bin in /opt/homebrew/bin/node /usr/local/bin/node; do
    if [ -x "$bin" ]; then node_bin=$bin; break; fi
  done
fi
cat engine.js cases.js menu-model.js island-model.js island-mac.js macos.js | /usr/bin/osascript -l JavaScript - "$PWD" "${1-}" "$node_bin"
