'use strict';

// Display strings owned by the engine and the bundled examples. Both UIs
// keep identifiers, paths, aliases and real session titles outside this table.
const BellShared = (() => {
  const words={
    '收到新任务':'New task',
    '准备调用工具':'Tool starting',
    '发起授权请求':'Permission requested',
    '工具已返回':'Tool returned',
    '开始压缩上下文':'Compaction started',
    '上下文压缩结束':'Compaction finished',
    '子任务启动':'Subtask started',
    '子任务结束':'Subtask finished',
    '主任务停止输出':'Main task stopped',
    '本轮被中断':'Turn interrupted',
    '会话已关闭':'Session closed',
    '已出现授权提示':'Approval prompt',
    '已出现交互提示':'Input requested',
    '交互已回应':'Input received',
    '等待文档审阅':'Review requested',
    '等待浏览器交互':'Browser input needed',
    '本轮达到执行上限':'Turn limit reached',
    '本轮执行失败':'Turn failed',
    '工具执行失败':'Tool failed',
    '会话已打开':'Session opened',
    '模型开始处理':'Model started',
    '模型返回，等待后续步骤':'Model returned',
    '仍有后台任务':'Background work',
    '本轮开始':'Turn started',
    '本轮结束':'Turn ended',
    '本轮中断':'Turn interrupted',
    '记录新进度':'Progress recorded',
    '用量更新':'Usage updated',
    'Gemini 桌面端':'Gemini desktop',
    '通用 Hook':'Generic hook',
    '未知来源':'Unknown source',

    '缺少可识别的轮次事件':'No recognized turn events.',
    '事件时间晚于本机时间，请检查时钟':'Event is in the future. Check your clock.',
    '请回到会话审阅文档':'Return to the session to review the document.',
    '请回到浏览器完成交互':'Return to the browser to continue.',
    '有交互提示，等待你回应':'The agent is waiting for your input.',
    '已出现授权提示，请回到会话确认':'Review the approval prompt in the session.',
    '并行或同名调用，暂时无法确认哪一项已处理':'Multiple calls could match this result.',
    '提示已超过两分钟，尚未看到明确结果':'No clear result after two minutes.',
    '曾发起授权请求，可能已由系统处理':'The system may have handled this request.',
    '本轮已中断，请回到原会话检查进度后再决定是否继续':'Turn interrupted. Check progress before resuming.',
    '本轮已结束，结果请回原窗口查看':'Turn ended. Check the result in the original window.',
    '超过 2 分钟没有确认状态的新证据':'No status update for over two minutes.',
    '会话已打开，等待任务信号':'Session open. Waiting for a task.',
    '正在压缩上下文':'Compacting context',
    '子任务已结束，主任务状态未知':'Subtask ended. Main task status unknown.',

    '首次读取时已存在，保留待办，不重复提醒':'Already waiting when connected. No repeat alert.',
    '已加入待处理，同一请求只提醒一次':'In your inbox. One alert per request.',
    '已展开灵动岛，同一请求不重复展开':'Top panel opened once for this request.',
    '当时正在查看面板，未打断操作':'Panel already open. No interruption.',
    '当时正在设置，未自动展开灵动岛':'Settings were open. No interruption.',
    '当时未开启灵动岛提醒，仅列入待处理':'Top panel alerts were off. Kept in the inbox.',
    '当时未开启系统通知，仅列入待处理':'Notifications were off. Kept in the inbox.',
    '已请求系统通知，无法确认是否送达':'System notification requested. Delivery unconfirmed.',
    '系统通知调用失败，请检查通知权限':'Notification failed. Check permissions.',
    '已在页内提醒，当时未开启桌面提醒':'Shown on the page. Desktop alerts were off.',
    '已请求浏览器通知，无法确认是否送达':'Browser notification requested. Delivery unconfirmed.',
    '桌面提醒不可用，已保留页内提醒':'Desktop alerts unavailable. Kept on the page.',
    '已稍后提醒':'Snoozed',
    '本次已忽略':'Dismissed',
    '文件快照只展示状态，不发送提醒':'Snapshot only. No alerts.',
    '只读日志仅显示进度，不发送交互提醒':'Read-only log. Progress only, no alerts.',
    '只读模式暂停交互提醒 · ⋯ → 返回本地信号':'Alerts paused in read-only mode. Use ⋯ to switch to hooks.',
    '仅能检测生成状态，无法识别交互提示':'Generation only. Cannot detect interaction prompts.',
    '已稍后提醒，到时仍待处理才会再提醒':'Snoozed. A reminder will appear only if still pending.',
    '本次已忽略，不会更改授权状态':'Dismissed. Permissions unchanged.',
    '提示已超过 2 分钟，保留记录，不再弹窗':'Prompt over two minutes old. No more pop-ups.',
    '无法匹配并发请求，请回到会话核实':'Concurrent requests. Check the session.',
    '仅收到授权请求，尚无明确的人工交互提示':'Permission requested. No confirmed prompt yet.',
    '模拟交互提示，仅在演示中显示':'Simulated prompt. Only shown in the demo.',
    '明确提示已静音，其他请求待核实':'Prompt muted. Other requests need verification.',
    '未记录到本次提醒':'No record of this alert.',
    '执行异常仅在列表标记，默认不弹窗':'Failures appear in the list without a pop-up.',
    '已收到请求对应的结果，无需继续提醒':'Matching result received. No more alerts.',
    '本轮已结束，无待处理的交互':'Turn ended. Nothing awaiting input.',
    '缺少可靠信号，暂不提醒':'No reliable signal. Holding alerts.',
    '尚未收到需要你回应的提示':'No prompt needs your attention.',

    '支付模块重构':'Refactor payments',
    '接口联调':'API integration',
    '回归测试':'Regression tests',
    '搜索排序':'Search ranking',
    '接口文档':'API docs',
    '索引更新':'Index update',
    '数据迁移':'Data migration',
    '发布前检查':'Pre-release checks',
    '工具等待授权':'Tool waiting for approval',
    '主任务先结束，子任务还在跑':'Main task ended before its subtask',
    '工具返回后本轮结束':'Turn ended after tool returned',
    '开始后长时间没有新信号':'No activity after launch',
    '两个子任务只结束了一个':'One of two subtasks finished',
    '最后一个子任务已结束':'Last subtask finished',
    '另一个工具返回，授权仍未解决':'Unrelated tool returned while approval was pending',
    '已确认并拿到工具结果':'Tool result after approval',
    '授权请求后中断本轮':'Turn interrupted after permission request',
    '结束后收到延迟的统计消息':'Late usage after turn ended',
    '中断后又收到会话关闭':'Session closed after interruption',
    'Codex 中断后收到用量更新':'Usage after a Codex interruption',
    '本轮失败后会话关闭':'Session closed after failure',
    '过期的授权信号':'Stale permission request'
  };
  function en(text) {
    if(typeof text!=='string') return text;
    if(Object.hasOwn(words,text)) return words[text];
    if(text.startsWith('稍后提醒到期 · ')) return 'Snooze ended · '+en(text.slice('稍后提醒到期 · '.length));
    if(text.endsWith('，请查看原窗口')) return en(text.slice(0,-'，请查看原窗口'.length))+'. Check the original window.';
    if(text.endsWith('，尚未收到结束信号')) return en(text.slice(0,-'，尚未收到结束信号'.length))+'. No end signal yet.';
    const children=/^(主任务已中断，)?仍有 (\d+) 个子任务(?:未结束|未收到结束信号)$/.exec(text);
    if(children) return (children[1]?'Main task interrupted. ':'')+children[2]+
      (children[2]==='1'?' subtask':' subtasks')+' still open.';
    return text.replace(/^(Antigravity(?: IDE| App| CLI)?) · 子任务$/,'$1 · Subtask');
  }
  return {en};
})();
if(typeof module!=='undefined') module.exports=BellShared;
