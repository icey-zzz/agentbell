# AgentBell

**Find the coding agent waiting for you.** A small panel at the top of your Mac brings together local Codex, Claude Code, Gemini CLI and Antigravity sessions. Check why a task needs attention, see how long it has waited, and return to the right window when a verified target is available.

[简体中文](README.zh-CN.md) · [Quick start](#quick-start) · [Validation](VALIDATION.md) · [Contributing](CONTRIBUTING.md) · [MIT](LICENSE)

![AgentBell top panel showing a simulated Claude Code permission prompt](docs/island.png)

## Quick start

For the v0.5 alpha with the top panel, use **Code → Download ZIP** on the **main** branch and extract the entire folder. The older alpha.4 release covers Codex and Claude Code. The interface currently uses Chinese labels. No npm install, API key, or model call is needed for either demo.

| Try it | What to open |
| --- | --- |
| Any desktop browser | Open the extracted [index.html](index.html) locally. Select **模拟新提醒** and follow **查看会话** to the newly flagged session. |
| macOS top panel | Double-click [Demo.command](Demo.command) or run the command below. Keep the terminal open. Choose **退出 AgentBell** in the menu bar to quit. |
| Live monitoring | Use Node.js 22+ and follow [Connect your agents](#connect-your-agents). |

```sh
./AgentBell.command --demo
```

Try **模拟新授权请求** in the panel. The waiting count goes from one to two. Choose **模拟定位** and **模拟已处理** on a request. The remaining card stays visible. The menu bar starts at **演示 3** because it also counts one unverified request and one failure. The demo uses synthetic signals and never opens a real session or posts a system notification.

## Follow this Codex thread

Run `./AgentBell.command --current` from a Codex session that exposes `CODEX_THREAD_ID` (macOS, Node.js 22+). The panel checks progress every three seconds and shows the state even when collapsed. It stops if there is no unique match. This mode installs no hooks and cannot detect approval prompts.

Read-only Codex mode shows the session title by default, even on the collapsed strip for a single session. Expand it to see the short ID. AgentBell matches the full thread ID to `thread_name` in the last 2 MiB of `$CODEX_HOME/session_index.jsonl` (under `~/.codex` by default). Missing titles fall back to numbered labels. It never derives names from messages or copies titles to signals or system notifications.

Before screen sharing, turn off **显示会话标题** in the gear menu to hide titles and aliases and stop reading the index. Use **设置会话别名…** on a bell menu row for a temporary override. Clear it to restore the name. Codex stays unchanged.

Open **全部会话 → 查看进度** to see the current turn's start, most recent progress signal and elapsed time. An interruption or end freezes the duration until the next turn. A missing start leaves the duration unavailable.

The initial read covers up to the last 16 MiB. Later polls read complete appended records. A missing turn boundary can leave the state unavailable. Without a thread ID, choose a Codex log manually from the bell menu.

## Top panel and settings

- Hover over or click the strip at the top edge of the main display. On a Mac with a notch, the controls sit on either side of the camera. **待处理** shows explicit prompts and reminders you requested. **全部会话** includes other states and muted sessions. Use the page buttons for longer lists.
- A new prompt opens the panel without taking keyboard focus. Use the gear or **设置…** in the menu to change hover behavior, animation and auto-collapse after 3, 7 (default) or 15 seconds. Leaving the panel with the pointer collapses it sooner. Select **手动** to keep it open until you click the chevron. Settings stay open while you edit them. Resolved requests disappear on the next refresh. The default polling interval is three seconds.
- For read-only Codex logs, **正常结束时展开** opens the list on a transition from running to completed. It defaults to off and skips historical completions.
- **回到会话** uses a verified route when available. **手动定位** shows a lookup hint. **1 分钟后提醒** schedules a local reminder if the request remains open. **本次忽略** silences it. Use **恢复提醒** under **全部会话** to undo either choice. The original agent still handles the decision.
- Automatic hook cards show the provider, short ID, state and age. Opt-in names are shown on deliberate inspection. The panel can be visible during screen sharing. To use system banners instead, choose **改用系统通知** in the menu. **关闭桌面提醒** disables automatic alerts. Preferences stay on this Mac. Demo changes are temporary. The panel and system banners never fire together.

![Local browser dashboard with synthetic sessions across four hosts](docs/dashboard.png)

## Supported agents

| Agent | What AgentBell sees | Important limitation |
| --- | --- | --- |
| Codex | Local permission requests, tool activity, turn boundaries and subagents | An authorization request may be reviewed automatically. AgentBell flags it for verification. |
| Claude Code | Tool and subagent events, explicit permission prompts, interaction dialogs and failures | Some prompt notifications arrive after an idle delay. |
| [Gemini CLI](https://geminicli.com/docs/hooks/reference/) | Tool permission prompts, tool outcomes, context compression and turn boundaries | CLI only. Canceling a prompt can leave it unresolved until the next signal. |
| [Antigravity](https://antigravity.google/docs/hooks/) · experimental | Model and tool progress, background work, explicit errors and idle stops | No dedicated approval event. No desktop conversation deep link. |

Orca and iTerm2 provide routes back to a terminal. The Codex desktop link is experimental. The browser view stays local to the page. AgentBell never grants permission or types into a session.

## Connect your agents

1. Run `./AgentBell.command` with Node.js 22+ installed. Select **接入与诊断** (connections) and choose a host. The demo and manually selected Codex logs also work without Node.
2. Choose anonymous numbering or opt into project folder names. Review the file, command and events. Click **开始接入** to apply. Repeat for each host you want to monitor. Existing Orca hooks stay in place.
3. Start a fresh session. Review the command and trust it in the host if required. For Codex and Gemini CLI, use `/hooks`. In Antigravity IDE, check **Customizations → Hooks**. A configured hook can still be awaiting trust. Check **接入与诊断** after submitting a task to verify recent delivery.
4. Select a row to inspect its last six events. Use **回到会话** to request focus, **1 分钟后提醒** to snooze, or **本次忽略** to dismiss the current requests. None of these actions answers a prompt. Use **全部会话** for overflow beyond twelve rows.

### CLI

```sh
node agentbell.cjs doctor
node agentbell.cjs setup --source codex
node agentbell.cjs setup --source claude --label "Docs"
node agentbell.cjs setup --source gemini
node agentbell.cjs setup --source antigravity
node agentbell.cjs uninstall --source claude
```

Setup and uninstall preview changes. To confirm, repeat the same command with `--apply HASH` using the digest from the preview. A changed configuration requires a fresh preview. Replace `--label NAME` with `--project` to show the working directory's last component. The default stays anonymous. Use `--json` for structured results.

User-level targets are `$CODEX_HOME/hooks.json` (default `~/.codex/hooks.json`), `$CLAUDE_CONFIG_DIR/settings.json` (default `~/.claude/settings.json`), `~/.gemini/settings.json` for Gemini CLI and `~/.gemini/config/hooks.json` for Antigravity. Antigravity IDE, App and CLI share the named `agentbell` entry. A name collision stops setup. Disabled hooks stay disabled. Each update backs up the existing file, checks for concurrent edits and replaces it atomically. Uninstall removes only matching owned groups. Review any edited or duplicated entries manually. After moving the checkout or Node executable, uninstall and set up again. For manual project-level integration, inspect `node hook.cjs --config --source codex` or substitute another source from the list above. Don't enable both manual and managed hooks for the same events.

## What the bell means

| Signal | Status and response |
| --- | --- |
| Claude Code permission or interaction notification, or Gemini CLI `ToolPermission` | Waiting for input. The top panel opens by default for new prompts. |
| Permission request alone, ambiguous result, or prompt older than two minutes | Needs verification. Automatic review may have handled it. No automatic alert. |
| Explicit tool or turn failure | Inspect the original session. A later successful tool can clear the tool failure. |
| Explicit `Interrupt` or `turn_aborted` | Interrupted. Clears outstanding prompts for this turn without a badge or completion alert. |
| Recent work, turn end, incomplete evidence | Running, ended or unknown. An ended turn does not prove success. |

A plain stop, a session closing, or inactivity alone cannot identify an interruption. The status does not imply who interrupted the turn. To try this in the browser demo, select **已中断** and click **模拟开始新一轮**.

The menu bar badge counts unsilenced sessions in the first three categories. Requests age out at 24 hours. Old requests on attach do not replay. Focus, sleep, throttling and OS permissions may affect delivery. Selected logs and demos never send system notifications. Switching back to hooks restores your notification preferences. Snooze, ignore and ad hoc aliases are local to the running view.

- **[Codex](https://developers.openai.com/codex/hooks/)** — local command hooks. Permission signals can precede automatic review. Some browser approvals and interactive questions are [missing from the hook stream](https://github.com/openai/codex/issues/62039). Manually selected rollout files only show progress.
- **[Claude Code](https://code.claude.com/docs/en/hooks)** — uses permission and input notifications, tool results, subagent and failure events. Normal idle notifications are ignored. The host may delay a prompt while you type.
- **Gemini CLI** — Gemini desktop is outside this integration. Gemini CLI 0.74.1 did not report an immediate resolution when we pressed Esc. If this happens, the alert drops to verification after two minutes. An associated result, a new turn or an end signal can clear the request. Use the dismiss action to silence it sooner.
- **Antigravity** — each conversation has its own row, including subagents. A model response can be followed by more work. A normal `Stop` with `fullyIdle: false` keeps the row running. Only the CLI can use terminal routes. We verified configuration loading in the CLI and tested event handling with synthetic inputs.
- **Return routes** — a connected Orca terminal, an exact iTerm2 session GUID (macOS Automation permission may be required), or an experimental local Codex thread link after checking its transcript filename. Delivery of a URL does not guarantee selection. Missing, ambiguous or expired targets require manual lookup. No typing, approvals or task launches.

The browser accepts up to eight selected JSONL files. Choose `~/.agentbell/signals.jsonl` for all connected agents. Browsers with file handles can refresh every three seconds. Otherwise reopen the file for a new snapshot. Browser alerts are opt-in and navigate within the page. Only the Mac menu can use private return targets. Except for `--current`, each reader processes at most the last 2 MiB per file. Truncation or missing or out-of-order events can affect the inferred state.

## Privacy and development

The v2 feed contains a source, timestamp, normalized event, confidence and truncated hashes of identifiers. The reader accepts v1 as Codex. Neither the collector nor the view saves message text, command arguments or tool results. The hook receives host JSON in memory. Hashes are linkable. Keep local files private.

Under `~/.agentbell`, raw return identifiers and optional aliases live separately in private files. Targets expire after 24 hours and are cleaned on the next active sweep or session end. Backups can contain confidential host settings. Backups and the pseudonymous feed stay on disk until removed. After uninstalling all managed hooks, close the views before cleaning up local data. Review the backups first.

```sh
node --test test.cjs integration.test.cjs
./AgentBell.command --self-test
./AgentBell.command --timing-test
```

To support another agent, add a source and event mapping in [adapters.cjs](adapters.cjs), register its settings location and parser allowlist, then test its consent, correlation and failure semantics. The shared [engine](engine.js) runs in Node, the browser and macOS JavaScript for Automation.
