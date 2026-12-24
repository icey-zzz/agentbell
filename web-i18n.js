'use strict';

const BellWeb = ((shared)=>{
  const words={
    '等待处理':'Waiting','待核实':'Verify','执行异常':'Failed','执行中':'Running','已中断':'Stopped',
    '本轮结束':'Ended','状态未知':'Unknown','已完成 · 未读':'Ended · New','异常 · 未读':'Failed · New',
    '回到原窗口核实是否需要你确认。看板只观察，不会代你操作。':'Check the original window. The dashboard cannot act on your behalf.',
    '系统可能自动处理。请查看原窗口，确认是否需要你。':'This may be automatic. Check the original window to see if you need to act.',
    '工具失败后仍可能继续执行，详情以原窗口为准。':'The task may continue after a tool failure. Check the original window.',
    '最近观察到活动，等待下一个信号。':'Recent activity detected. Waiting for the next signal.',
    '中断不会计入待办，也不会触发完成提醒。':'Interrupted turns do not count as pending and do not trigger completion alerts.',
    '结束信号只说明本轮停止，无法证明任务成功。':'An end signal does not confirm success.',
    '可能在长时间运行，也可能已经离线。请检查原窗口。':'The agent may still be running or may be offline. Check its window.',

    '演示模式　/　模拟信号':'DEMO  /  SIMULATED SIGNALS',
    '本地跟踪　/　每 3 秒复查':'LOCAL  /  CHECKING EVERY 3 SECONDS',
    '文件快照　/　重新选择以更新':'SNAPSHOT  /  REOPEN TO REFRESH',
    '重置演示':'Reset demo','断开并返回演示':'Back to demo',
    '暂时没有新任务':'No new tasks','没有可识别的会话':'No sessions detected',
    '暂无明确的交互请求':'No confirmed prompts',
    '有新进度时，会话会重新出现。':'Sessions will reappear when there is new activity.',
    '请选择 AgentBell 信号文件或 Codex 日志。':'Choose an AgentBell signal file or a Codex log.',
    '时间未知':'Time unknown','时间异常':'Invalid time','刚刚':'Just now',
    '活跃会话':'Active sessions','全部会话':'All sessions','显示全部':'Show all','只看活跃':'Active only',
    '这里暂无会话':'No sessions here','收起列表':'Show less',
    '暂时没有活跃会话，点「显示全部」查看其余会话。':'No active sessions. Select “Show all” to see the rest.',
    '提醒':'Alert','最近的信号':'Recent signals',
    '使用 Mac 菜单栏的「回到会话」定位。网页没有本机窗口权限。':'Use the Mac menu bar to return to your session. The dashboard cannot switch windows.',
    '标为已读并收起':'Mark as read and hide','归档本次记录':'Archive this result','1 分钟后提醒':'Snooze 1 min',
    '本次忽略':'Dismiss','设置备注名 · 仅本页':'Set an alias for this page',
    '会话备注名（留空恢复原名）':'Session alias (leave blank to restore the original)',
    '会话':'Session','移除本次模拟':'Remove sample','重新演示这个会话':'Replay this session',
    '模拟工具返回':'Simulate tool result','模拟主任务结束':'End main task','模拟子任务结束':'End subtask',
    '模拟压缩结束':'Finish compaction','模拟新任务开始':'Start new task','模拟开始新一轮':'Start new turn',
    '模拟本轮结束':'End turn',

    '只分析文件末尾 2 MiB，较早的事件可能缺失。':'Only the final 2 MiB were analyzed. Earlier events may be missing.',
    '遇到损坏或未写完的记录，以下状态仅供参考。':'Some records are incomplete or invalid. Status may be inaccurate.',
    '普通 Codex 日志缺少授权事件，仅供查看轮次进度。':'Codex logs show progress only. They do not include approval signals.',
    '一次最多选择 8 个文件。已保留当前看板。':'Select up to eight files. Your current view is unchanged.',
    '正在读取本地文件…':'Reading local files…',

    '模拟场景':'Scenario','预期':'Expected','只看末条':'Last event',
    'AgentBell · 跟踪上下文':'AgentBell · Event history','基线 · 只看最后一条':'Baseline · Last event',
    '逐窗查找':'Window by window','使用 AgentBell':'With AgentBell','开始计时':'Start timer',
    '停止计时':'Stop timer','重新测量':'Run again','切换次数':'Switches','误报':'False alerts','漏报':'Missed alerts',
    '两轮计时和三个计数都记录后显示差异。数据仅在本页保留。':'Time both runs and enter all three counts to compare them. Results stay on this page.',

    '关闭桌面提醒':'Turn off alerts','开启桌面提醒':'Enable alerts',
    '桌面提醒不可用，仍可使用页内提醒和标签页计数。':'Desktop alerts unavailable. In-page alerts and tab counts are still active.',
    '仅为本次连接的新请求发送桌面提醒。浏览器可能延迟后台刷新。':'Desktop alerts apply to new requests in this connection. Background updates may be delayed.',
    '未获得通知权限，已保留页内提醒和标签页计数。':'Notification permission unavailable. In-page alerts and tab counts are still active.',
    'AgentBell · 有会话需要查看':'AgentBell · Session needs attention',
    '有会话可能需要确认。点击查看对应会话。':'A session may need your input. Click to view it.',
    '有会话需要查看':'Needs attention','请回原窗口核实是否需要确认':'Check the original window for a prompt.',
    'AgentBell · 本地会话看板':'AgentBell · Local sessions'
  };
  function create(preferred) {
    let code=/^zh(?:[-_]|$)/i.test(preferred)?'zh-CN':'en';
    const pick=(zh,en)=>code==='en'?en:zh;
    function text(zh) {
      if(code!=='en') return zh;
      if(Object.hasOwn(words,zh)) return words[zh];
      const file=/^文件 (\d+) (暂无可识别的状态事件。|读取失败，请重新选择。)$/.exec(zh);
      if(file) return 'File '+file[1]+(file[2].startsWith('读取')?' could not be read. Select it again.':' has no recognized events.');
      return shared.en(zh);
    }
    return {pick,text,get code(){return code;},toggle(){code=pick('en','zh-CN');}};
  }
  return {create};
})(typeof module==='undefined'?BellShared:require('./shared-i18n.js'));
if(typeof module!=='undefined') module.exports=BellWeb;
