# AgentBell for Windows · v0.7.0-alpha.1

Windows x64 · Test branch · 测试分支

## 在 Windows 上试用

1. 将 ZIP 完整解压到个人账户下的本地固定目录，例如文档目录里的 AgentBell。运行 **AgentBell.exe**，无需另装 Node.js 或使用管理员权限。请保留同目录下的 DLL 和 resources 文件夹。测试包未经签名，如系统或单位策略阻止运行，请停止并核对来源。
2. 首次打开是演示。点「待处理 → 支付模块重构 → 模拟已处理」，橙点应该消失，执行数从 1 变成 2。点右上角 × 或按 Esc 收回托盘。找不到小猫时，展开任务栏的隐藏图标，或再次打开同一个 EXE。右键小猫可以退出。
3. 点「查看本机会话」。只读查看近 24 小时的本机 Codex 进度，以及已经接入的 Hook 信号。设置里可以切换语言、关闭会话标题与桌面提醒、调整空闲会话的保留时间。子任务和已识别的归档会话会被过滤。
4. 在设置中选择 Codex 或 Claude Code，先核对配置文件、命令和事件，再决定是否确认接入。已有设置会在本机备份。重开助手会话，在宿主中检查 /hooks 并按需确认信任。**日志无法触发授权提醒**。Codex 的授权请求通常只进入「待核实」。Claude Code 明确的人工提示可以触发系统提醒，具体送达受 Windows 通知设置影响。
5. 点击任务查看最近信号。「稍后」和「忽略」只影响提醒。仅当本地记录、桌面来源和协议处理程序均可核对时才尝试打开 Codex Desktop 对应会话。没有可靠跳转目标时，请回原窗口操作。Windows Terminal 标签页、WSL 和远程会话定位暂未支持。

**卸载或移动前**，先在本机模式的设置中断开已接入的助手。在助手中核对配置，再从托盘退出并移走文件夹。不会自动删除配置备份。不要把已设为 Hook 的程序目录放在共享可写的位置。

## Try it on Windows

1. Extract the entire ZIP to a permanent, local folder writable only by your user account. Run **AgentBell.exe** without administrator rights. Keep the DLLs and resources folder together. Node.js is bundled. This preview is unsigned. Respect Windows security prompts and device policies.
2. In the sample Inbox, open **Refactor payments → Mark resolved**. The dot clears and the running count changes from 1 to 2. Close to the tray with × or Esc. Look in hidden icons or launch the EXE again to reveal the panel. Right-click the cat to quit.
3. **See local sessions** reads recent native Codex logs and connected hooks. The gear opens language, title visibility, notifications and idle timeout settings. The running badge uses + for ten or more. Hover for the full count.
4. In Settings, preview a hook before connecting. Verify the file, command and events. Existing settings are backed up locally. Start a new host session and review /hooks. Codex hooks expect a PowerShell host. Claude Code needs support for command hooks with an args array. Hooks are optional. Only explicit interaction prompts from supported hooks or reminders you requested trigger system alerts. Windows may delay or suppress them.
5. Use the arrow on a verified Codex Desktop session to request a return. The client does not acknowledge selection. Other rows show activity and a manual hint. No Windows Terminal tab selection, WSL or remote routing in this preview. Disconnect integrations **before** moving or removing the folder. Quit from the tray.

## Local files · 本地文件

- Windows preferences and anonymous archive marks live under the application's user data folder in %APPDATA%. The demo never reads your agent sessions. Switching to demo does not uninstall hooks.
- The live view reads bounded records from the local Codex sessions and session_index.jsonl. Display titles stay in memory. Switch titles off before sharing your screen. Hook-only sessions use anonymous IDs.
- By default the setup preview targets %USERPROFILE%\.codex\hooks.json or %USERPROFILE%\.claude\settings.json. CODEX_HOME and CLAUDE_CONFIG_DIR override these locations. Use native Windows folders without junctions or shell expansion characters.
- Hook records, installation receipts and settings backups live in %USERPROFILE%\.agentbell\windows. Only the past 24 hours of signals are displayed. Older daily files are pruned when a new daily feed is created. Backups can contain sensitive original settings. Keep them private and remove them manually when no longer needed.
- No model calls, approval automation or telemetry. Support for Windows notification delivery and external session focus is experimental. Use only invented test sessions for public feedback.

## Check the test branch · 开发验证

From the source checkout, run the following with Python 3.10+ and Node.js 22+.

    node --test windows/model.test.cjs windows/recent.test.cjs windows/hooks.test.cjs
    python scripts/test-package-windows.py
    python scripts/package-windows.py --download --cache win-cache --out win-release

The packaging script verifies pinned official Electron and Node.js archives before use. It copies selected files into a portable ZIP. It does not compile source. With the ZIP extracted on Windows, run AgentBell.exe --self-test from a terminal to exercise the tray, isolated renderer, demo and language switch in an isolated profile. The self-test never edits agent settings or sends real notifications.
