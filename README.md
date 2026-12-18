# AgentBell

**One Mac menu for Codex and Claude Code.** See which session needs attention, how long it has been waiting, and where to return. No model calls, web server, or package installation.

[中文使用说明](README.zh-CN.md) · [Verification and release criteria](VALIDATION.md) · **v0.4 alpha**

![AgentBell dashboard with six synthetic Codex and Claude Code sessions](docs/dashboard.png)

## Try it in a minute

Open [index.html](index.html) locally for the browser demo, or double-click [AgentBell.command](AgentBell.command) on macOS. The interface currently uses Chinese labels. Keep the terminal open while the menu is running.

```sh
./AgentBell.command --demo
```

Look for **演示 3**. The three items include a human prompt, a possible request and a failure. Simulate an incoming prompt, a tool result and a turn ending. The count should go from 3 to 4, then back to 3. Demo mode uses fixtures and sends no desktop alerts.

## Connect your agents

1. Run `./AgentBell.command` with Node.js 22+ installed. Select **接入与诊断** (connections) and choose a host. The demo and manually selected Codex logs also work without Node.
2. Choose anonymous numbering or opt into project folder names. Review the file, command and events. Click **开始接入** to apply. Repeat for the other host. Existing Orca hooks stay in place.
3. Start a fresh session. Review the command and trust it in the host if required. For local Codex, use `/hooks`. A configured hook can still be awaiting trust. Check **接入与诊断** after submitting a task to verify recent delivery.
4. Select a row to inspect its last six events. Use **回到会话** to request focus, **1 分钟后提醒** to snooze, or **本次忽略** to dismiss the current requests. None of these actions answers a prompt. Use **全部会话** for overflow beyond twelve rows.

### CLI

```sh
node agentbell.cjs doctor
node agentbell.cjs setup --source codex
node agentbell.cjs setup --source claude --label "Docs"
node agentbell.cjs uninstall --source claude
```

Setup and uninstall preview changes. To confirm, repeat the same command with `--apply HASH` using the digest from the preview. A changed configuration requires a fresh preview. Replace `--label NAME` with `--project` to show the working directory's last component. The default stays anonymous. Use `--json` for structured results.

User-level targets are `$CODEX_HOME/hooks.json` (default `~/.codex/hooks.json`) and `$CLAUDE_CONFIG_DIR/settings.json` (default `~/.claude/settings.json`). Each update backs up the existing file, checks for concurrent edits and replaces it atomically. Uninstall removes only matching owned groups. Review any edited or duplicated entries manually. After moving the checkout or Node executable, uninstall and set up again. For manual project-level integration, inspect `node hook.cjs --config --source codex` or use `--source claude`. Don't enable both manual and managed hooks for the same events.

## What the bell means

| Signal | Status and response |
| --- | --- |
| Claude Code notification for a permission prompt or an elicitation dialog | Waiting for input. Default desktop alert in the Mac local feed. |
| Permission request alone, ambiguous result, or prompt older than two minutes | Needs verification. Automatic review may have handled it. No automatic alert. |
| Claude Code tool or turn failure | Inspect the original session. A later successful tool can clear the tool failure. |
| Recent work, turn end, incomplete evidence | Running, ended or unknown. An ended turn does not prove success. |

The badge counts unsilenced sessions in the first three categories. Requests age out at 24 hours. Old requests on attach do not replay. Focus, sleep, throttling and OS permissions may affect delivery. Switching sources turns off desktop alerts. Snooze, ignore and ad hoc aliases are local to the running view.

- **[Codex](https://developers.openai.com/codex/hooks/)** — local command hooks. Permission signals can precede automatic review. Some browser approvals and interactive questions are [missing from the hook stream](https://github.com/openai/codex/issues/62039). Manually selected rollout files only show progress.
- **[Claude Code](https://code.claude.com/docs/en/hooks)** — uses permission and input notifications, tool results, subagent and failure events. Normal idle notifications are ignored. The host may delay a prompt while you type.
- **Return routes** — a connected Orca terminal, an exact iTerm2 session GUID (macOS Automation permission may be required), or an experimental local Codex thread link after checking its transcript filename. Delivery of a URL does not guarantee selection. Missing, ambiguous or expired targets require manual lookup. No typing, approvals or task launches.

The browser accepts up to eight selected JSONL files. Choose `~/.agentbell/signals.jsonl` for both agents. Browsers with file handles can refresh every three seconds. Otherwise reopen the file for a new snapshot. Browser alerts are opt-in and navigate within the page. Only the Mac menu can use private return targets. Each reader processes at most the last 2 MiB per file. Truncation or missing or out-of-order events can affect the inferred state.

## Privacy and development

The v2 feed contains a source, timestamp, normalized event, confidence and truncated hashes of identifiers. The reader accepts v1 as Codex. Neither the collector nor the view saves message text, command arguments or tool results. The hook receives host JSON in memory. Hashes are linkable. Keep local files private.

Under `~/.agentbell`, raw return identifiers and optional aliases live separately in private files. Targets expire after 24 hours and are cleaned on the next active sweep or session end. Backups can contain confidential host settings. Backups and the pseudonymous feed stay on disk until removed. After uninstalling both hooks, close the views before cleaning up local data. Review the backups first.

```sh
node --test test.cjs integration.test.cjs
./AgentBell.command --self-test
./AgentBell.command --timing-test
```

To support another agent, add a source and event mapping in [adapters.cjs](adapters.cjs), register its settings location and parser allowlist, then test its consent, correlation and failure semantics. The shared [engine](engine.js) runs in Node, the browser and macOS JavaScript for Automation.
