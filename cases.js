'use strict';
// Each tuple is a scenario, its expected state and its input stream.
// Times are seconds before the (fixed) observation point.
const scenarios = [
  ['工具等待授权', 'wait', [['UserPromptSubmit',72],['PreToolUse',43,'build'],['PermissionRequest',36,'build'],['PermissionPrompt',30,'build']]],
  ['主任务先结束，子任务还在跑', 'busy', [['UserPromptSubmit',68],['SubagentStart',32,'test'],['Stop',11]]],
  ['正在压缩上下文', 'busy', [['UserPromptSubmit',51],['PostToolUse',32],['PreCompact',8]]],
  ['工具返回后本轮结束', 'done', [['UserPromptSubmit',96],['PermissionRequest',65,'read'],['PostToolUse',41,'read'],['Stop',25]]],
  ['开始后长时间没有新信号', 'unknown', [['UserPromptSubmit',445],['PreToolUse',313]]],
  ['两个子任务只结束了一个', 'busy', [['UserPromptSubmit',55],['SubagentStart',36,'a'],['SubagentStart',32,'b'],['Stop',20],['SubagentStop',10,'b']]],
  ['最后一个子任务已结束', 'done', [['UserPromptSubmit',55],['SubagentStart',39,'a'],['Stop',20],['SubagentStop',10,'a']]],
  ['另一个工具返回，授权仍未解决', 'verify', [['UserPromptSubmit',91],['PermissionRequest',26,'edit'],['PostToolUse',18,'read']]],
  ['已确认并拿到工具结果', 'busy', [['UserPromptSubmit',98],['PermissionRequest',42,'edit'],['PostToolUse',9,'edit']]],
  ['授权后中断本轮', 'done', [['UserPromptSubmit',88],['PermissionRequest',33],['Interrupt',25]]],
  ['结束后收到延迟的统计消息', 'done', [['task_started',62],['task_complete',28],['token_count',25]]],
  ['过期的授权信号', 'verify', [['UserPromptSubmit',400],['PermissionRequest',380]]]
].map(([title, expected, steps]) => ({
  title, expected,
  events: steps.map(([kind, age, id]) => ({
    kind, ts: 1_800_000_000_000 - age * 1000,
    ...(kind.startsWith('Subagent') ? {agent:id} : {tool:id})
  }))
}));
if (typeof module !== 'undefined') module.exports = scenarios;
