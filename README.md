# AgentBell

**Which coding agent is waiting for you?** One cat in your Mac menu bar tracks Codex, Claude Code, Gemini CLI, Antigravity, Pi and TRAE. Click it to see who needs a reply, how long they’ve waited and where to return. Everything stays on your Mac.

**[Try the interactive demo](https://icey-zzz.github.io/agentbell/)** · [Download the Mac ZIP](https://github.com/icey-zzz/agentbell/releases/download/v0.6.0-alpha.1/AgentBell-v0.6.0-alpha.1.zip) · [Quick start](#quick-start) · [简体中文](README.zh-CN.md) · [Validation](VALIDATION.md) · [Contributing](CONTRIBUTING.md) · [MIT](LICENSE)

Try the website with fictional sessions, or unzip [v0.6.0-alpha.1](https://github.com/icey-zzz/agentbell/releases/tag/v0.6.0-alpha.1) on your Mac and double-click **Demo.command**. The demo needs no Node.js, API key or agent account.

**The number on the compact strip counts running sessions. The orange dot means someone needs a reply, even at zero.** Click **Inbox** to see the request.

<img src="docs/menu-en.png" width="492" alt="AgentBell menu with a waiting prompt and four more simulated sessions">

## Quick start

**For everyday use**, put the extracted folder somewhere permanent. With Node.js 22+ installed, double-click **Install.command**, then open **AgentBell.app** in Finder. It starts in read-only mode. Approval alerts require [hook setup](#connect-your-agents).

**Language** follows your Mac or browser on first use. Choose **Settings → Language** in the panel or use the language switch on the local dashboard. The two preferences are independent. The Mac demo forgets its selection on quit.

The ZIP contains unsigned scripts. Review the [release checksum and files](https://github.com/icey-zzz/agentbell/releases/tag/v0.6.0-alpha.1) first. If macOS blocks the launcher, the [interactive demo](https://icey-zzz.github.io/agentbell/) and the local `index.html` work in a browser.

For terminal use, run these commands from the extracted folder. Keep the terminal open and quit via **⋯ → Quit AgentBell** before trying another mode.

| Try it | What to open |
| --- | --- |
| Mac menu bar demo | `./AgentBell.command --demo --menu` uses synthetic sessions. Click the cat, then **Inbox → Test jump → Mark resolved** to resolve the sample prompt and clear the dot. |
| Your Codex sessions | `./AgentBell.command --recent --menu` (Mac, Node.js 22+). Click the cat, then **All** for recent sessions including idle ones. Read-only, no hooks required, no approval alerts. |
| Desktop browser demo | Open the extracted `index.html` locally. Click **Try an alert** and **View session**. |
| Interaction alerts | [Connect your agents](#connect-your-agents) to receive supported prompts. Codex logs alone cannot confirm approvals. |

**Demo.command** opens the top panel. The compact strip counts running sessions. In this mode the separate menu bar badge counts all sessions needing attention, including failures and requests awaiting verification.

## Follow this Codex thread

Run `./AgentBell.command --current` from a Codex session that exposes `CODEX_THREAD_ID` (macOS, Node.js 22+). The panel checks progress every three seconds. When collapsed, the cat sits to the left of the camera and the running count to the right. It stops if there is no unique match. This mode installs no hooks and cannot detect approval prompts.

Expand the read-only list for the Codex session title and short ID. AgentBell matches the full thread ID to `thread_name` in the last 2 MiB of `$CODEX_HOME/session_index.jsonl` (under `~/.codex` by default). Missing titles fall back to numbered labels. It never derives names from messages or copies titles to signals or system notifications.

Before screen sharing, turn off **Show session titles** in the gear menu to hide titles and aliases and stop reading the index. Use **Set session alias…** on a row under **⋯ → Session actions** for a temporary override. Clear it to restore the name. Codex stays unchanged.

In the menu bar or island, choose **Resume ↗** on the right to go directly to the matching session. Click its name or elapsed time for the local timeline, which also offers a return button. If no target can be verified, the action stays **Progress**. The timeline shows the turn's start, latest progress and elapsed time. An interruption or end freezes the duration until the next turn. A missing start leaves the duration unavailable.

The first poll reads up to the last 16 MiB for progress. Later polls read complete appended records. A missing turn boundary can leave the state unavailable. Without a thread ID, choose a Codex log manually from the **⋯** menu.

Pick one to eight logs with **Choose Codex logs…**. In the **⋯** menu, **Include other agents (read-only)** adds connected non-Codex agents alongside the selected Codex sessions. Codex hooks are excluded to prevent duplicates. This view suppresses approval alerts and switches windows only on an explicit return click. **Selected Codex sessions only** hides the other agents. Switching sources also resets this option. Use **Switch to local hooks** for normal hook notifications.

## Open or find the cat from Finder

On macOS with Node.js 22+, double-click [Install.command](Install.command) once. It creates `~/Applications/AgentBell.app` and leaves your login items and agent settings alone. Keep the checkout in place. Quit any earlier terminal instance before using the app.

Double-click **AgentBell** for the read-only recent view. This view suppresses approval alerts. You can keep the icon in the Dock or make a Finder alias on the desktop. If the menu bar is crowded, open the launcher again to reveal the same panel on the next refresh (normally within three seconds). No terminal window is needed.

Use **⋯ → Quit AgentBell** to quit. Remove the launcher to uninstall it. Hooks are managed separately. If the checkout or Node executable moves, move the old launcher aside and run the installer again.

**Did the cat pick up a local update?** Open **Settings** to see the check time and result at the bottom. Click **Recheck** to check again. If it says **Reopen to apply changes**, quit from **⋯** and start AgentBell the same way as before. Opening the Finder launcher while the panel is running only reveals it. If the check is unavailable, make sure the project files are present and readable.

The check compares the desktop scripts loaded at startup with the same files on disk. Hover over the result for both short fingerprints. It never contacts GitHub, downloads updates or restarts the panel. Hooks, the web dashboard and icons are outside this check.

## Menu bar only

The dot stays inside the cat icon. Hover to see how many sessions need a reply. Only explicit prompts show a dot, including those already present on first load. Snoozed, dismissed, expired and unverified requests do not light it up. A read-only view can show prompts from connected hooks without sending notifications.

Click the cat and choose **⋯ → Use menu bar only** to clear the notch area. The cat now shows the **running session count**, including a zero when idle. Single-digit counts keep the same width. Hover for a status summary. Clicking the cat opens the same session panel just below the icon. Click the cat again or the chevron to close. **⋯** lets you switch sources, restore the top panel or quit.

You can also use **Settings… → Display**. Your choice stays on this Mac and follows you across log selections. To try it for one launch, run `./AgentBell.command --current --menu` or `./AgentBell.command --demo --menu`. The flag alone leaves the saved preference intact.

### See active work first

When you open the menu bar or top panel, local hooks and recent sessions start on **Active**. Manually selected logs and `--current` stay scoped to your selection.

AgentBell hides sessions marked as subtasks, including Codex Guardian reviews, other Codex subagents and Antigravity child conversations. They have no separate cards, counts or alerts. A parent session still uses subagent start and stop events to track progress. Branches you create stay visible. AgentBell never infers session type from a title.

- **Active** prioritizes unresolved requests, failures, running tasks and unread results. Muted sessions stay hidden. Unresolved requests remain visible for up to 24 hours, even after their status changes to verification.
- **Inbox** shows explicit prompts and due reminders. Automatic prompt cards still open here.
- **All** also includes quiet, unknown and muted sessions. Interrupted, read and expired items disappear from the lists, counts and menus. Fresh activity brings the session back. AgentBell leaves the underlying data intact.

### Catch up after a break

Reopen **Active** at least a minute after closing a manual view to see pending requests, running tasks and new unread completions or failures. Each session contributes its latest state. This measures time between panel visits without monitoring system input. Switching sources or restarting resets the interval.

Unread means you have yet to view the result in AgentBell. Completed turns stay for two hours by default and failures for up to 24 hours. Open the details, successfully request a return to the agent, or click the checkmark to mark a result read. The archive icon dismisses an uncertain request or an unknown state locally. Explicit prompts and concurrent requests have no row-wide archive action.

The gear menu adjusts the page limit (3, 5 or 8 rows, default 5), unread retention (30 minutes, 2 hours or 24 hours) and idle timeout (5, 15, 30 or 60 minutes). After two minutes without progress, running tasks move to **All** as unknown. They disappear after 15 minutes of inactivity by default. Pending requests are exempt.

For read and archive marks, macOS preferences store only a pseudonymous session key, state and event timestamp. Marks expire after 24 hours and are pruned on startup and during periodic checks. The web dashboard uses the default timeouts and an explicit **Mark as read and hide** button. Its marks last only for the current connection.

### See recent sessions

Choose **Last 24 hours** in either panel or run `./AgentBell.command --recent --menu` (macOS, Node.js 22+). The current-thread and manual selection modes stay scoped to their logs until you switch.

Every 12 seconds the recent view checks the local Codex sessions tree for recently modified, uniquely identified rollouts owned by your account. It checks the first line within the first 128 KiB for subagent metadata, reads up to the last 16 MiB for progress and checks for appended records every three seconds. Cards combine these logs with connected hook feeds, deduplicate matching Codex sessions and require a valid event within 24 hours. When both sources cover one thread, the panel compares turn identifiers and timestamps so stale progress does not mask a newer stop or permission request. Late signals can still be ambiguous when turn IDs are missing.

This local view is read-only. You can explicitly return to verified sessions without entering commands or answering prompts. To resume hook notifications, choose **⋯ → Switch to local hooks**.

Returning from recent, current or selected Codex logs requires Node.js. AgentBell checks for a unique original file in the local sessions tree and verifies the first metadata record within the first 128 KiB. It retains no raw record. A matching terminal locator takes precedence. A verified Codex Desktop main thread needs no hook. The file identity and destination are checked again on click. External copies and unverifiable logs can show progress only.

## Top panel and settings

<img src="docs/waiting.png" width="225" alt="Compact strip with an orange dot and zero running sessions">

Here one agent is waiting for you and none are running. The space in the middle fits the Mac camera cutout.

- The cat rings briefly on expansion or a new alert. Disable animation in settings or enable Reduce Motion in macOS to keep it still. [Icon credits](icons/NOTICE.md)
- Hover over or click the strip at the top edge of the main display. On a Mac with a notch, the controls sit on either side of the camera. Use the page buttons for longer lists.
- The green count includes only running sessions across all pages. The single-digit view uses 20 points on either side of the notch. Only the number side grows for extra digits. A gray zero means none are running. The separate menu bar badge still counts sessions requiring attention.
- A new prompt opens the panel without taking keyboard focus. Use the gear on the expanded panel or **Settings…** in the menu to change hover behavior, animation and auto-collapse after 3, 7 (default) or 15 seconds. Leaving the panel with the pointer collapses it sooner. Select **Never** to keep it open until you click the chevron. Settings stay open while you edit them. Resolved requests disappear on the next refresh. The default polling interval is three seconds.
- For read-only Codex logs, **Open on completion** opens the list on a transition from running to completed. It defaults to off and skips historical completions.
- **Resume** uses a verified route when available. **Find manually** shows a lookup hint. **Snooze 1 min** schedules a local reminder if the request remains open. **Dismiss** silences it. Use **Unmute** under **All** to undo either choice. The original agent still handles the decision.
- Automatic hook cards show the provider, short ID, state and age. Open the list or details yourself to see names. The panel can be visible during screen sharing. With desktop alerts enabled, menu-only mode uses system banners and the top panel uses cards. Changing placement keeps muted alerts off. Demo changes are temporary.

![List preferences in the local demo](docs/list-settings.png)

## Supported agents

| Agent | What AgentBell sees | Important limitation |
| --- | --- | --- |
| Codex | Local permission requests, tool activity, turn boundaries and subagents | An authorization request may be reviewed automatically. AgentBell flags it for verification. |
| Claude Code | Tool and subagent events, explicit permission prompts, interaction dialogs and failures | Some prompt notifications arrive after an idle delay. |
| [Gemini CLI](https://geminicli.com/docs/hooks/reference/) | Tool permission prompts, tool outcomes, context compression and turn boundaries | CLI only. Canceling a prompt can leave it unresolved until the next signal. |
| [Antigravity](https://antigravity.google/docs/hooks/) · experimental | App, IDE and CLI when identifiable, background work, limits and errors | No dedicated approval event. Desktop return is app-level only. |
| [Pi](https://docs.pi.dev/latest/extensions) · 1.10 | Named sessions, blocking UI prompts, tools and final settlement after retries | Requires an extension. Early `agent_end` does not close a turn. |
| [TRAE / TRAE CN](https://docs.trae.cn/ide_hook-configuration-reference?lang=zh) | Permissions, questions, document review and browser interaction | Separate IDE configurations. Some notifications lack a tool ID. |
| Gemini for Mac · experimental | One running row while a generation control is visible | Off by default. No conversation names, completion, history or approvals. |
| [Generic hooks](docs/adapters.md) | Standard input or a small JSON mapping | Host must support passive events. No window targeting. |

**Open app** brings an existing, uniquely identified app to the front. It cannot select a specific conversation and does not mark a result as read.

Orca and iTerm2 provide routes back to a terminal. The Codex desktop link is experimental. The browser view stays local to the page. AgentBell never grants permission or types into a session.

### Session names on macOS

The cat menu and manually opened list show provider icons, names and short IDs. Session end removes the return target. A previously displayed name stays in memory until the row expires, you hide titles or switch sources. Names refresh with new signals and periodic checks. A temporary alias takes precedence, followed by the host name, an optional project label and the numbered fallback.

| Source | Name metadata |
| --- | --- |
| Codex | The local thread index, for hooks and read-only logs. |
| Claude Code | Custom titles take precedence over automatic titles. AgentBell checks matching `custom-title` and `ai-title` records and supports [SessionStart custom titles](https://code.claude.com/docs/en/hooks#sessionstart). |
| Gemini CLI | [Session metadata](https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/services/chatRecordingTypes.ts) may contain a `summary`. AgentBell labels it **Summary**. It may differ from the name in the host. |
| Antigravity | The [hook ID and application directory](https://antigravity.google/docs/hooks/) select a title in the existing app, IDE or CLI index. Experimental, requires a compatible index and the macOS SQLite utility. |

Pi uses the host's explicit session name. TRAE and generic hooks use labels or short identifiers. Gemini for Mac shows app activity only.

Log reads are bounded. If matching metadata is missing, inaccessible or outside the read window, AgentBell falls back without using a message, preview or command. The web dashboard cannot access private host indexes. Turn off **Show session titles** to hide names, summaries and aliases and stop title lookups. This display preference leaves hooks installed.

## Connect your agents

1. Run `./AgentBell.command` with Node.js 22+ installed. Select **Connections** and choose a host. The demo and manually selected Codex logs also work without Node.
2. Choose numbering or project folder names as a fallback for missing titles. Review the file, command and events. Click **Connect** to apply. Repeat for each host you want to monitor. Existing Orca hooks stay in place.
3. Start a fresh session. Review the command and trust it in the host if required. For Codex and Gemini CLI, use `/hooks`. In Antigravity IDE, check **Customizations → Hooks**. A configured hook can still be awaiting trust. Check **Connections** after submitting a task to verify recent delivery.
4. Select a row to inspect its last six events. Use **Resume** to request focus, **Snooze 1 min** to snooze, or **Dismiss** to dismiss the current requests. None of these actions answers a prompt. Use the page controls to reach additional rows.

### CLI

```sh
node agentbell.cjs doctor
node agentbell.cjs setup --source codex
node agentbell.cjs setup --source claude --label "Docs"
node agentbell.cjs setup --source gemini
node agentbell.cjs setup --source antigravity
node agentbell.cjs setup --source pi
node agentbell.cjs setup --source trae
node agentbell.cjs setup --source trae-cn
node agentbell.cjs setup --source gemini-app
node agentbell.cjs adapters
node agentbell.cjs uninstall --source claude
```

- **Pi** installs `~/.pi/agent/extensions/agentbell.js` (respects `PI_CODING_AGENT_DIR`). Review the extension and its local module before enabling it. Run `/reload` in Pi or restart after setup or removal.
- **TRAE** uses `~/.trae/hooks.json`, **TRAE CN** uses `~/.trae-cn/hooks.json`. Enable global hooks in the corresponding IDE. Avoid importing duplicate Claude hooks.
- **Gemini for Mac** uses a local switch in `~/.agentbell/gemini-desktop.json`. Only enable it if comfortable granting macOS Accessibility access to the process running AgentBell. This is a broad system permission. Review it manually in System Settings → Privacy & Security → Accessibility. AgentBell inspects window structure, roles and control IDs only. It never clicks a control or saves a desktop observation to disk. The row disappears when the stop button cannot be found. Disconnect in **Connections** and manage the system permission separately.
- **Other agents** can use a [generic hook](docs/adapters.md) without changing the engine. Try `node hook.cjs --adapter example --config` to see the host command.

Setup and uninstall preview changes. To confirm, repeat the same command with `--apply HASH` using the digest from the preview. A changed configuration requires a fresh preview. Replace `--label NAME` with `--project` to show the working directory's last component. The default stays anonymous. Use `--json` for structured results.

User-level targets are `$CODEX_HOME/hooks.json` (default `~/.codex/hooks.json`), `$CLAUDE_CONFIG_DIR/settings.json` (default `~/.claude/settings.json`), `~/.gemini/settings.json` for Gemini CLI and `~/.gemini/config/hooks.json` for Antigravity. Antigravity IDE, App and CLI share the named `agentbell` entry. A name collision stops setup. Disabled hooks stay disabled. Each update backs up the existing file, checks for concurrent edits and replaces it atomically. Uninstall removes only matching owned groups. Review any edited or duplicated entries manually. After moving the checkout or Node executable, uninstall and set up again. For manual project-level integration, inspect `node hook.cjs --config --source codex` or substitute another JSON hook source (except Pi and Gemini for Mac). Don't enable both manual and managed hooks for the same events.

## What the status means

**Why didn't I get an alert?** Click a session name or elapsed time in either Mac panel. The **Alert** line explains what happened without switching windows. The web dashboard shows it in the selected session's status card.

- Finder starts in the read-only recent view. To receive new interaction alerts, connect the agent's hooks, select **⋯ → Switch to local hooks** and enable alerts in Settings.
- Prompts already present on connection stay visible without a replay. A permission request alone stays unverified. Find snoozed or ignored requests under **All**.
- The explanation describes the current request during this connection. Changing the display mode does not rewrite an earlier attempt. A notification request cannot confirm delivery. The reasons stay in memory.

| Signal | Status and response |
| --- | --- |
| Explicit prompts from Claude Code, Gemini CLI, Pi, TRAE or a generic adapter | Waiting for input. The top panel opens by default for new prompts. |
| Permission request alone, ambiguous result, or prompt older than two minutes | Needs verification. Automatic review may have handled it. No automatic alert. |
| Explicit tool or turn failure | Inspect the original session. A later successful tool can clear the tool failure. |
| Explicit `Interrupt` or `turn_aborted` | Interrupted. Clears outstanding prompts for this turn without a badge or completion alert. |
| Recent work, turn end, incomplete evidence | Running, ended or unknown. An ended turn does not prove success. |

A plain stop, a session closing, or inactivity alone cannot identify an interruption. The status does not imply who interrupted the turn. Aggregate views hide interrupted tasks.

With the top panel visible, the menu bar badge counts active sessions in the first three categories. In menu-only mode it counts running sessions. Requests age out at 24 hours. Old requests on attach do not replay. Focus, sleep, throttling and OS permissions may affect delivery. Selected logs and demos never send system notifications. Switching back to hooks restores your notification preferences. Snooze, ignore and ad hoc aliases are local to the running view.

- **[Codex](https://developers.openai.com/codex/hooks/)** — local command hooks. Permission signals can precede automatic review. Some browser approvals and interactive questions are [missing from the hook stream](https://github.com/openai/codex/issues/62039). Manually selected rollout files cannot detect approvals.
- **[Claude Code](https://code.claude.com/docs/en/hooks)** — uses permission and input notifications, tool results, subagent and failure events. Normal idle notifications are ignored. The host may delay a prompt while you type.
- **Gemini CLI** — Gemini CLI 0.74.1 did not report an immediate resolution when we pressed Esc. If this happens, the alert drops to verification after two minutes. An associated result, a new turn or an end signal can clear the request. Use the dismiss action to silence it sooner.
- **Antigravity** — a model response can be followed by more work. A normal `Stop` with `fullyIdle: false` keeps the row running. Only the CLI can use terminal routes. We verified configuration loading in the CLI and tested event handling with synthetic inputs.
- **Return routes** — a connected Orca terminal, an exact iTerm2 session GUID (macOS Automation permission may be required), or an experimental local Codex thread link after checking its transcript filename. Delivery of a URL does not guarantee selection. Missing, ambiguous or expired targets require manual lookup. No typing, approvals or task launches.

The browser accepts up to eight selected JSONL files. Choose `~/.agentbell/signals.jsonl` for all connected hook sources. Gemini desktop activity stays in the native panel. Browsers with file handles can refresh every three seconds. Otherwise reopen the file for a new snapshot. Browser alerts are opt-in and navigate within the page. Only the Mac menu can use private return targets. The browser and manual log picker read up to the last 2 MiB per file for progress. For larger files, they also check the first line for subagent metadata. Truncation or missing or out-of-order events can affect the inferred state.

## Privacy and development

The v2 feed contains a source, timestamp, normalized event, confidence and truncated hashes of identifiers. Generic feeds include the public adapter slug. Antigravity can include the surface. Codex and Antigravity can include a subagent flag. The reader accepts v1 as Codex. Neither the collector nor the view saves message text, command arguments or tool results. The hook receives host JSON in memory. Hashes are linkable. Keep local files private.

Under `~/.agentbell`, private target files hold session IDs for name lookups, hashed project directory identifiers, explicit Claude and Pi names when supplied, return identifiers and optional labels. Targets expire after 24 hours and are cleaned on the next active sweep or session end. Backups can contain confidential host settings. Backups and the pseudonymous feed stay on disk until removed. After uninstalling all managed hooks, close the views before cleaning up local data. Review the backups first.

```sh
node --test test.cjs integration.test.cjs web-alerts.test.cjs native-i18n.test.cjs web-i18n.test.cjs
./AgentBell.command --self-test
./AgentBell.command --timing-test
```

To support another agent, start with the [adapter guide](docs/adapters.md). Hosts that need their own installation or return logic can use a built-in [adapter](adapters.cjs). The shared [engine](engine.js) runs in Node, the browser and macOS JavaScript for Automation.
