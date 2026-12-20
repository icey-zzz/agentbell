# Generic hooks · 通用 Hook

Connect a local tool that can pipe one JSON object to a command when an event occurs. AgentBell observes the event and leaves the host's decisions alone. No dependency, daemon or network listener is needed. Use Node.js 22+ from the checkout root.

如果工具能在事件发生时把一条 JSON 传给本地命令，就能接入。每次传一个对象，进程退出前关闭标准输入。只上报事件和标识，别把日志、对话或密钥当成输入。以下命令在项目根目录执行。

## 1. Check a standard event · 试跑标准事件

```sh
printf '%s\n' '{"session_id":"demo","hook_event_name":"UserPromptSubmit"}' |
  node hook.cjs --name my-tool --check
node hook.cjs --name my-tool --config
```

`--check` prints a normalized signal with hashed identifiers and writes nothing. Missing IDs and unmapped events fail the check. `--config` prints the local command and event names. Review the command, then register it in the host **without** these diagnostic flags. The normal hook writes to `~/.agentbell/signals.jsonl` and returns no decision. Remove the command in the host to disconnect. Avoid hosts that interpret an empty response as approval.

`--check` 只打印脱敏结果，无法识别的事件会返回非零退出码。`--config` 显示支持的事件名和含本机路径的命令，切勿提交输出。确认宿主可以安全接收空响应后，在宿主里注册该命令，实际运行不带这两个参数。在 AgentBell 本地信号列表里查看 **Hook · my-tool**。卸载时从宿主移除命令。

## 2. Map a different format · 适配其他格式

```sh
node agentbell.cjs adapters
node hook.cjs --adapter example --config
printf '%s\n' '{"event":"approval.shown","session":{"id":"demo"},"call":{"id":"c1"}}' |
  node hook.cjs --adapter example --check
```

Copy [example.json](../adapters/example.json) to `adapters/my-tool.json`. Use `--adapter my-tool` instead of `--name my-tool`. A manifest contains only `version: 1`, `fields` (AgentBell field → host dot path) and `events` (host event → AgentBell event). There is no code execution, interpolation or directory scanning for executable plugins.

复制示例，修改字段路径和事件映射即可。适配器名采用小写字母开头的 1–32 位英文小写字母、数字或连字符，不能占用内置来源名。**名称会明文显示和保存**，请用公开产品名。同名的两种接入方式共用会话空间。不同名称下即使会话编号相同也会分开。

- **Public ID** — 1–32 lowercase letters, digits and hyphens, starting with a letter. Built-in provider names are reserved. The ID is stored in clear text. Each ID has its own session namespace.
- **Fields** — required `session_id` and `hook_event_name`. Optional `turn_id`, `tool_name`, `tool_use_id`, `request_id`, `agent_id`. Only string values up to 512 characters are read. Use stable opaque identifiers. For an optional local label use `--label Docs`.
- **字段** — 前两个为必填项，字段值仅接受不超过 512 个字符的字符串。尽量同时上报轮次和工具调用 ID。只传稳定编号，不能用提示词当标识。适配器不能请求窗口跳转、注入命令或添加任意信号字段。

| Host evidence / 宿主证据 | Normalized event / 事件 |
| --- | --- |
| Session opened / 新会话 | `SessionStart` |
| Turn started / 开始本轮 | `UserPromptSubmit` |
| Tool started or returned / 工具开始、返回、出错 | `PreToolUse`, `PostToolUse`, `PostToolUseFailure` |
| Approval requested, possibly automatic / 发起申请，可能自动通过 | `PermissionRequest` |
| User actually sees a prompt / 已显示授权、提问、审阅、浏览器交互提示 | `PermissionPrompt`, `InputPrompt`, `ReviewPrompt`, `BrowserPrompt` |
| Interactive prompt resolved / 交互问题已处理 | `ElicitationResult` |
| Turn ended, failed or explicitly canceled / 结束、失败或明确中断 | `Stop`, `StopFailure`, `Interrupt` |
| Session closed / 关闭会话 | `SessionEnd` |

Only explicit prompts can raise a desktop reminder. A matching tool result clears an approval prompt. Silence is not completion. See [engine.js](../engine.js) for the full allowlist. Sources that require a custom response protocol or app access need a separately reviewed integration.

## 3. Contribute · 贡献适配器

Follow [CONTRIBUTING.md](../CONTRIBUTING.md). Include a link to the host format, a mapping, synthetic tests in [integration.test.cjs](../integration.test.cjs) and short setup/removal steps. Test an unrelated tool result, a duplicate, a missing ID, privacy and a full turn. Separate real observations from simulations.

新增来源先开 Issue 说明事件来源与隐私影响。PR 附宿主格式链接、JSON 映射、接入和移除步骤、虚构样例及测试。至少覆盖一次完整轮次、无关工具返回、重复事件、缺失 ID 和敏感字段过滤，注明哪些行为是真机验证过的。

```sh
node --test test.cjs integration.test.cjs
```
