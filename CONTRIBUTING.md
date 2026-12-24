# Contributing to AgentBell

External pull requests are welcome. Small fixes, translations, accessibility improvements and synthetic regression cases are good first contributions. You can open a focused PR directly. For a new agent or a change to permissions or stored data, please open an issue to discuss the event source and privacy implications first.

欢迎外部贡献。小修复、翻译、无障碍改进和模拟回归用例可直接提 PR。新增 Agent、权限或持久化字段时，请先在 Issue 中说明事件来源和隐私影响。

Start with the [generic hook guide](docs/adapters.md) and [sample manifest](adapters/example.json). Most passive JSON sources only need a data mapping and tests. Use `--check` with fictional data before registering any command.

欢迎贡献[通用 Hook 适配器](docs/adapters.md)。复制[示例 JSON](adapters/example.json)，用虚构数据和 `--check` 验证，无需先修改真实配置。

## Reproduce a problem

Include the OS, agent version, host (desktop, iTerm2 or Orca), expected state and actual state. Use invented identifiers and a short synthetic event sequence. For instance, try a permission request followed by an unrelated tool returning in the same turn.

Never attach real conversation files, commands, tokens, configuration backups, full paths or screenshots of private work. Use the built-in demo for screenshots. If you used AI assistance, review the diff yourself and describe what you verified.

## Test a change

Fork the repository, make a branch from `main` and keep the change focused. Use Node.js 22 or later. No package install is needed.

```sh
node --test test.cjs integration.test.cjs web-alerts.test.cjs native-i18n.test.cjs web-i18n.test.cjs
```

For macOS changes, also run the native checks.

```sh
./AgentBell.command --self-test
./AgentBell.command --timing-test
```

For web changes, open `index.html` locally at narrow and wide viewport sizes. Filter for failures, simulate a new prompt, jump to the matching row and simulate the tool result. Check the badge and verify that the demo does not ask for notification permission.

The public preview lives in `docs/index.html`. Keep it self-contained and fictional. Test both languages, the Inbox filter, the simulated reply and replay with reduced motion enabled. The Mac ZIP includes the offline dashboard at the root and excludes the public preview.

Before packaging, run `sh scripts/test-package-release.sh` on a Mac to check the file list, permissions, checksum and reproducibility. Use `sh scripts/package-release.sh v0.6.0-alpha.1 /path/to/fresh-folder` with the intended version and an empty output folder.

## Keep agent integrations safe

- For built-in integrations, normalize each host's events in `adapters.cjs`. Add explicit parser support and test missing, late and duplicate signals. Keep the original host decision untouched.
- Test installation and removal with a temporary home and dummy third-party settings. Never use personal settings as test fixtures.
- Keep raw identifiers out of the shared event stream. Never send telemetry, enter commands into an agent session or approve a tool call.
- Explain how you checked your change, which tests passed, and what still needs a real host. Keep synthetic and real measurements separate. Update the English and Chinese guides for user-facing changes.

By submitting a contribution, you agree to license it under the project's [MIT License](LICENSE).
