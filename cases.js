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
  ['授权请求后中断本轮', 'interrupted', [['UserPromptSubmit',88],['PermissionRequest',33],['Interrupt',25]]],
  ['结束后收到延迟的统计消息', 'done', [['task_started',62],['task_complete',28],['token_count',25]]],
  ['中断后又收到会话关闭', 'interrupted', [['UserPromptSubmit',91],['Interrupt',30],['SessionEnd',20]]],
  ['Codex 中断后收到用量更新', 'interrupted', [['task_started',79],['turn_aborted',30],['token_count',23]]],
  ['本轮失败后会话关闭', 'failed', [['UserPromptSubmit',90],['StopFailure',45],['SessionEnd',36]]],
  ['过期的授权信号', 'verify', [['UserPromptSubmit',400],['PermissionRequest',380]]]
].map(([title, expected, steps]) => ({
  title, expected,
  events: steps.map(([kind, age, id]) => ({
    kind, ts: 1_800_000_000_000 - age * 1000,
    ...(kind.startsWith('Subagent') ? {agent:id} : {tool:id})
  }))
}));
// Separate UI practice from the fixed classifier benchmarks.
scenarios.demo = () => [
  ['claude','支付模块重构','等待你确认工具权限',0,['PostToolUse','Stop']],
  ['codex','接口联调','申请权限后还没有工具结果',7,['PostToolUse','Stop']],
  ['gemini','回归测试','工具执行失败',[['UserPromptSubmit',100],['PostToolUseFailure',20]],['PostToolUse','Stop']],
  ['antigravity','搜索排序','模型已返回，后台任务仍在执行',[['PreInvocation',68],['PostInvocation',32],['BackgroundWork',11]],['Stop']],
  ['pi','接口文档','本轮已经结束',[['UserPromptSubmit',60],['Stop',25]],['UserPromptSubmit','Stop']],
  ['trae-cn','索引更新','长时间没有进度',4,['PostToolUse','Stop']],
  ['codex','数据迁移','本轮已中断',[['task_started',112],['item_completed',73],['turn_aborted',52]],['task_started','task_complete']]
].map(([source,name,topic,example,kinds],i)=>({
  id:String(i),source,name,topic,short:['c97e20','aa03f1','057ba3','5f12de','42d29e','ad72cf','e48d61'][i],
  events:Array.isArray(example)?example.map(([kind,age])=>({kind,ts:1_800_000_000_000-age*1000})):
    scenarios[example].events.slice(),
  steps:kinds.map(kind=>({kind,tool:i===0?'build':'edit',agent:kind==='SubagentStop'?'test':''}))
}));
if (typeof module !== 'undefined') module.exports = scenarios;
