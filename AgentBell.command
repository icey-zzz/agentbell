#!/bin/sh
# Run plain JavaScript in the built-in macOS script host. No install or build.
set -eu
usage() {
  echo 'Usage: ./AgentBell.command [--menu] [--demo | --current | --recent] or ./AgentBell.command --self-test | --timing-test' >&2
  exit 2
}
mode='' placement=''
for option in "$@"; do
  case "$option" in
    --menu) [ -z "$placement" ] || usage; placement=$option ;;
    --demo|--current|--recent|--self-test|--timing-test) [ -z "$mode" ] || usage; mode=$option ;;
    *) usage ;;
  esac
done
case "$mode" in --*-test) [ -z "$placement" ] || usage ;; esac
if [ "$(uname -s)" != Darwin ]; then
  echo 'The menu bar needs macOS. Open index.html for the browser dashboard.' >&2
  exit 1
fi
cd -P "$(dirname "$0")"
if [ "$mode" != --self-test ] && [ "$mode" != --timing-test ]; then
  echo 'AgentBell · Click the cat in the menu bar. Leave this window open. To stop, choose Quit AgentBell or press Ctrl+C.'
  echo 'AgentBell · 点击菜单栏的小猫查看会话。保留这个窗口，选择「退出 AgentBell」或按 Ctrl+C 结束。'
fi
node_bin=$(command -v node || true)
if [ -z "$node_bin" ]; then
  for bin in /opt/homebrew/bin/node /usr/local/bin/node; do
    if [ -x "$bin" ]; then node_bin=$bin; break; fi
  done
fi
if [ "$mode" = --recent ] || [ "$mode" = --current ]; then
  if [ -z "$node_bin" ]; then echo 'Node.js is required to locate Codex sessions. 需要 Node.js 来定位 Codex 会话。' >&2; exit 1; fi
fi
if [ "$mode" = --current ]; then
  AGENTBELL_CURRENT_LOG=$("$node_bin" ./current.cjs)
  export AGENTBELL_CURRENT_LOG
fi
# Hash the exact bytes sent to JXA, even if the checkout changes during startup.
# The sentinel keeps command substitution from stripping trailing newlines.
set -- engine.js desktop.js cases.js shared-i18n.js native-i18n.js menu-model.js island-model.js island-mac.js macos.js
bundle=$(cat "$@" && printf .)
bundle=${bundle%.}
digest=$(printf '%s' "$bundle" | /usr/bin/shasum -a 256 2>/dev/null) || digest=''
printf '%s' "$bundle" | /usr/bin/osascript -l JavaScript - "$PWD" "$mode" "$node_bin" "$placement" "${digest%% *}" "$@"
