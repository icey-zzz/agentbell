'use strict';

// Only translate AgentBell's own strings. User titles, project labels, paths,
// IDs and hook commands must remain literal, including in an English UI.
const BellNative = (shared => {
  const en={
    '等待处理':'Waiting','待核实':'Verify','执行异常':'Failed','执行中':'Running',
    '已中断':'Interrupted','状态未知':'Unknown','已完成 · 未读':'Done · Unread','异常 · 未读':'Failed · Unread',
    '等待审阅':'Review needed','等待浏览器':'Browser input','等待你回应':'Needs input','等待工具授权':'Needs approval',
    '会话':'Session','摘要':'Summary','当前会话':'Current session','日志':'Log','时间未知':'Unknown time','刚刚':'Just now',
    '最近进度':'Latest activity','最近用量更新':'Last usage update','最后信号':'Last signal',
    '提醒':'Alert','需关注':'Needs attention','等你回应':'Awaiting input','演示':'Demo','演示模式':'Demo mode',
    '模拟新授权请求':'Simulate request','模拟工具返回':'Tool returned','模拟任务结束':'End demo task','重置演示':'Reset demo',
    '收起':'Collapse','模拟定位':'Test jump','切回应用  ↗':'Open app  ↗','回到会话  ↗':'Resume  ↗',
    '查看进度':'Progress','查看详情':'Details','手动定位':'Find manually','查看进度和提醒原因':'View progress and alert details',
    '标为已读并收起':'Mark as read and hide','归档本次记录，不改变授权状态':'Archive this entry without changing permissions',
    '恢复提醒':'Unmute','只切回正在运行的应用，不切换会话':'Focus the running app only. The session stays unchanged.',
    '返回列表':'Back to list','模拟已处理':'Mark resolved','请按来源和会话编号手动查找':'Find the session by agent and ID.',
    '1 分钟后提醒':'Snooze 1 min','本次忽略':'Dismiss','上一页':'Previous','下一页':'Next',
    'AgentBell 设置':'AgentBell settings','仅本次演示':'Demo only','自动保存到本机':'Saved on this Mac',
    '常驻显示':'Display','灵动岛':'Top panel','仅菜单栏':'Menu bar','正常结束时展开':'Open on completion',
    '小猫旁的数字':'Cat counter','执行中的会话数':'Running sessions','灵动岛提醒':'Top panel alerts',
    '系统通知':'System notifications','桌面提醒':'Desktop alerts','演示模式不发送通知':'No notifications in demo mode',
    '显示会话标题':'Show session titles','悬停展开':'Open on hover','收放动画':'Animate panel',
    '系统已开启减少动态效果':'Reduce Motion is on','无人操作时收起':'Auto-collapse',
    '3 秒':'3s','7 秒':'7s','15 秒':'15s','手动':'Never',
    '空闲后隐藏':'Hide idle sessions after','未读结果保留':'Keep unread results','每页最多显示':'Sessions per page',
    '5 分钟':'5 min','15 分钟':'15 min','30 分钟':'30 min','1 小时':'1 hr','2 小时':'2 hr','24 小时':'24 hr',
    '3 条':'3','5 条':'5','8 条':'8','语言':'Language',
    '模拟会话':'Demo sessions','近 24 小时 · 只读':'Last 24h · Read-only','Codex 与其他助手 · 只读':'Codex + others · Read-only',
    '当前 Codex 会话 · 只读':'Current Codex · Read-only','Codex 日志 · 只读':'Codex logs · Read-only','本地 Hook 信号':'Local hooks',
    '重新检查':'Recheck','接入与诊断  ›':'Connections  ›','无法核对版本，请检查本地文件':'Check local files',
    '本地已变更，退出再打开即可生效':'Reopen to apply changes','运行版本与本地一致':'Running local version',
    '更多 · 会话来源、操作和退出':'More · Sources, actions and quit','返回':'Back','设置':'Settings',
    '活跃':'Active','待处理':'Inbox','全部':'All','执行中、未解决的请求、未读结果和异常':'Running sessions, pending requests, unread results and failures',
    '明确的交互提示和到期提醒':'Confirmed prompts and due reminders','当前会话，包括暂时空闲和静音的会话':'Includes idle and muted sessions',
    '只读':'Read-only','汇总近 24 小时':'Last 24 hours','只读查看近期 Codex 日志和已接入的助手，切换后暂停桌面提醒':'Review recent Codex logs and connected agents. Desktop alerts pause in this mode.',
    '只读进度':'Read-only progress','暂时没有新任务':'No new tasks','等待会话进度':'Waiting for progress','等待接入':'Connect an agent',
    '暂时没有活跃会话':'No active sessions','暂时没有需要回应的会话':'Nothing needs your attention',
    '收到新进度后，会话会自动出现':'Sessions appear here when activity resumes.',
    '近 24 小时未读到有效的轮次信号':'No turn events in the last 24 hours.','接入与诊断':'Connections',

    '近期会话 · 只读':'Recent sessions · Read-only','当前会话 · 只读':'Current session · Read-only','所选日志':'Selected logs','本地信号':'Local hooks',
    '近 24 小时':'Last 24h','近 24 小时暂无信号':'No signals in the last 24 hours','点击查看会话':'Click to view sessions',
    'Codex · 实验性':'Codex · Experimental','切回应用':'Open app','回到会话':'Resume session','无法定位 · 请按来源和编号手动查找':'Find this session by agent and ID',
    '设置会话别名…':'Set session alias…','会话操作':'Session actions','设置…':'Settings…','仅用菜单栏':'Use menu bar only','显示灵动岛':'Show top panel',
    '关闭桌面提醒':'Turn off desktop alerts','开启桌面提醒':'Turn on desktop alerts','立即刷新':'Refresh now','选择 Codex 日志…':'Choose Codex logs…',
    '汇总近 24 小时（只读）':'Last 24 hours (read-only)','只看当前 Codex 会话':'Current Codex session only',
    '仅看所选 Codex 会话':'Selected Codex sessions only','同时显示其他助手（只读）':'Include other agents (read-only)',
    '返回本地信号':'Switch to local hooks','试用模拟会话':'Try demo sessions','打开网页版演示':'Open web demo',
    '接入与诊断…':'Connections…','接入说明':'Setup guide','退出 AgentBell':'Quit AgentBell',
    '有会话需要查看，请点击菜单栏的小猫。':'A session needs attention. Click the cat in the menu bar.',
    '面板不可用，请从菜单栏查看会话':'Panel unavailable. Use the menu bar.',
    '已发送定位请求，请核对 Codex 窗口':'Requested session focus. Check the Codex window.',
    '无法安全定位':'Could not identify the session','设置会话别名':'Set session alias',
    '只在本次启动中显示。留空恢复默认名称。':'Shown until you quit AgentBell. Leave blank to restore the default.',
    '保存':'Save','别名格式不支持':'Invalid alias','使用 1–32 个字母、汉字、数字、空格、点、横线或下划线。':'Use 1–32 letters, Chinese characters, digits, spaces, periods, hyphens or underscores.',
    '选择 1 至 8 份 Codex 会话日志。只在本地查看进度，不会发起授权。':'Choose 1–8 Codex logs. Local progress only. No permission requests.',
    '一次最多 8 份日志，已保留当前来源':'Choose up to 8 logs. Source unchanged.','无法打开日志，已保留当前来源':'Could not open logs. Source unchanged.',
    '桌面提醒不可用，请查看菜单栏':'Desktop alerts unavailable. Check the menu bar.',
    '近期 Codex 日志读取失败，仍显示已接入的助手':'Could not read recent Codex logs. Showing connected agents.',
    '正在生成 · 应用级':'Generating · App only','检测到生成控件，仅能切回 Gemini 应用。':'Generation indicator detected. Can only focus the Gemini app.',
    '文件已移走':'File moved','尚未发现 signals.jsonl':'No signals.jsonl yet',
    '无法读取':'Read failed','其他助手的信号读取失败':'Cannot read signals from other agents','读取失败':'Read failed',
    '请检查信号文件权限与格式':'Check file permissions and format','定位信息不可用，请检查接入与诊断':'Cannot locate sessions. Check Connections.',
    '仅读取了末尾 2 MiB':'Only the last 2 MiB were read','已跳过不完整记录':'Skipped incomplete records','未识别到轮次事件':'No turn events',
    '没有识别到 Hook 信号':'No hook signals','可能缺少本轮开始信号':'Turn start may be missing','普通日志仅显示进度':'Logs show progress only',

    '知道了':'OK','需要 Node.js 22+':'Node.js 22+ required','连接 Agent 需要 Node。仍可试用演示或查看手选日志。':'Node.js is required to connect agents. You can still try the demo or choose logs manually.',
    '已检测到':'Detected','未检测到':'Not detected','最近采集于':'Last event','接入你的第一个 Agent':'Connect your first agent',
    '✓ 已有 Orca 配置，会一并保留。':'✓ Existing Orca configuration will be preserved.',
    '选择一个来源预览设置。仅在确认后更改。':'Choose an agent to preview changes. Nothing is changed until you confirm.',
    '关闭':'Close','预览配置':'Preview','无法读取配置':'Cannot read configuration','请检查 JSON 格式、目录和文件权限。':'Check the JSON format, folder and file permissions.',
    '没有会话标题时显示什么？':'What if a session has no title?',
    '默认显示宿主提供的标题或摘要。可在设置中关闭「显示会话标题」，只显示编号。项目名仅保存到本机定位记录。':'AgentBell shows titles or summaries supplied by your agent. Turn off “Show session titles” to show only IDs. Project names stay in local navigation records.',
    '匿名编号':'Anonymous ID','显示目录名':'Folder name','取消':'Cancel','无需更改':'No changes needed','确认配置差异':'Review changes',
    '断开接入':'Disconnect','开始接入':'Connect','设置已更新':'Settings updated','已停用桌面观察。':'Desktop observation is off.',
    '只观察生成指示。请在系统设置 → 隐私与安全性 → 辅助功能中自行核对运行 AgentBell 的宿主，重启后检查接入与诊断。':'Only the generation indicator is observed. Review the host running AgentBell in System Settings → Privacy & Security → Accessibility. Restart and check Connections.',
    '请在 Pi 中运行 /reload 或重启 Pi。':'Run /reload in Pi or restart Pi.',
    '已处理可匹配的 Hook。请核对手动编辑过的条目，并重新打开会话。':'Removed matching hooks. Review manually edited entries and reopen your sessions.',
    '请在对应的 TRAE 中启用全局 Hook 后开启新会话。':'Enable global hooks in your TRAE app and start a new session.',
    '请重新打开会话，按宿主提示审核 Hook。Codex 和 Gemini CLI 可用 /hooks 检查，Antigravity IDE 请查看 Customizations → Hooks。收到首条事件后回到「接入与诊断」核对。':'Reopen your session and review hooks when prompted. Use /hooks in Codex or Gemini CLI. In Antigravity IDE, see Customizations → Hooks. Check Connections after the first event.',
    '接入未完成':'Setup incomplete','请检查 Node、配置语法、手动接入或预览后的更改。可在终端执行 node agentbell.cjs doctor。':'Check Node.js, configuration syntax, manual hooks and changes since preview. Run node agentbell.cjs doctor for details.',
    '同名文件或本地修改 · 请手动核对':'Conflicting file or edits. Check manually.',
    '发现配置 · 未找到 pi 命令':'Configuration found, pi command missing','尚未接入':'Not connected',
    '已启用 · 在菜单栏检查辅助功能权限':'Enabled. Check Accessibility in the menu bar.',
    '已收到宿主事件':'Receiving events','采集异常':'Event capture failed','已配置 · 请在 Pi 中 /reload':'Configured. Run /reload in Pi.',
    '发现手动配置，请检查重复项':'Manual setup found. Check for duplicates.',
    '已有同名 agentbell 配置 · 请手动核对':'Existing agentbell configuration. Check manually.',
    '配置已变更，请核对':'Configuration changed. Review it.',
    '已配置 · 请在 /hooks 检查信任，等待事件':'Configured. Review trust in /hooks. Waiting for events.',
    '已配置 · 等待新会话事件':'Configured. Waiting for a new session.',
    '采集异常 · 检查本地目录权限':'Capture failed. Check folder permissions.',
    '发现配置 · 未找到宿主命令':'Configuration found, agent command missing',
    '宿主已禁用部分或全部 Hook · 请在 /hooks 核对':'Hooks disabled. Check /hooks.',
    '宿主已禁用该 Hook · 保持原设置':'Hook disabled by host. Left unchanged.',
    '配置或采集记录异常 · 已停止写入':'Invalid configuration or capture records. Writes stopped.',
    'Gemini 未运行':'Gemini is not running','需手动允许辅助功能 · 未观察窗口':'Accessibility permission needed. No windows observed.',
    '未找到可观察的 Gemini 窗口':'No observable Gemini window','未检测到生成 · 不推断完成':'No generation detected. Completion unknown.',
    '正在生成':'Generating','窗口状态不可用 · 请检查辅助功能权限':'Window state unavailable. Check Accessibility.',
    '仅适用于 Gemini CLI。按 Esc 后宿主可能不发送取消事件。':'Gemini CLI only. Esc may not emit a cancellation event.',
    '全局配置由 IDE、App 和 CLI 共用。隐藏已识别的子任务，不推测审批。':'Global configuration shared by IDE, app and CLI. Known subtasks are hidden. Approval status is never inferred.',
    '写入一个 Pi 扩展。Pi 1.10+ 请在接入或卸载后 /reload。不会替你回答问题。':'Installs a Pi extension. In Pi 1.10+, run /reload after connecting or disconnecting. AgentBell never answers prompts.',
    '实验性。仅观察正在运行的 Gemini 是否显示停止按钮，需手动允许 macOS 辅助功能。不会读取聊天正文或保存窗口内容。':'Experimental. Checks for a stop button in the running Gemini app. Requires manual macOS Accessibility permission. No chat text is read or window content saved.',
    '请在 TRAE 中启用全局 Hook，避免同时导入相同的 Claude Hook。':'Enable global hooks in TRAE. Avoid importing the same Claude hooks twice.',
    '请在 TRAE CN 中启用全局 Hook，避免同时导入相同的 Claude Hook。':'Enable global hooks in TRAE CN. Avoid importing the same Claude hooks twice.',
    '未检测到宿主，保存配置不会安装应用。':'Agent not detected. Saving settings will not install it.',
    '仅清理本地安装记录。原配置中已被编辑或重复的 Hook 保持不变。':'Only local installation records will be removed. Edited and duplicate hooks stay unchanged.',
    '仅变更上列 AgentBell 接入项。已存在的配置会先备份。':'Only the listed AgentBell entries will change. Existing settings will be backed up first.',
    '无需更改。':'No changes needed.','未能匹配的条目请在宿主中手动核对。':'Review unmatched entries in the host app.'
  };
  let language='zh';
  function select(saved,locale) {
    if(saved==='zh'||saved==='en') return saved;
    return /^zh(?:[-_]|$)/i.test(locale)?'zh':'en';
  }
  function t(s) {
    if(language==='zh'||typeof s!=='string') return s;
    return Object.prototype.hasOwnProperty.call(en,s)?en[s]:shared.en(s);
  }
  function preview(text) {
    if(language==='zh') return text;
    return text.split('\n').map((line,i)=>{
      if(!i) return line.replace(/^Gemini 桌面端 · /,'Gemini desktop · ');
      if(/^[＋−] Gemini Desktop · 本机观察$/.test(line)) return line.slice(0,2)+'Gemini Desktop · Local observation';
      return Object.prototype.hasOwnProperty.call(en,line)?en[line]:line;
    }).join('\n');
  }
  function note(text) {
    if(language==='zh') return text;
    return text.split(' · ').map(part=>t(part).replace(/^(\d+) 份日志进度不完整$/,'Incomplete logs: $1')
      .replace(/^(\d+) 个文件读取受限$/,'Restricted files: $1')).join(' · ');
  }
  function duration(s) {
    return language==='zh'?s:t(s).replace(/^用时 /,'Took ').replace(/^已运行 /,'Running ')
      .replace(/ 小?时/g,'h').replace(/ 分钟?/g,'m').replace(/ 秒/g,'s').replace(/前$/,' ago');
  }
  function recap(s) {
    if(language==='zh') return s;
    return duration(s).replace(/^离开 /,'Away ').replace('以上','+').replace(/待回应/g,'waiting')
      .replace(/待核实/g,'to verify').replace(/新完成/g,'done').replace(/新异常/g,'failed').replace(/执行中/g,'running');
  }
  return {select,t,preview,note,duration,recap,use:s=>{language=select(s);},get english(){return language==='en';}};
})(typeof module==='undefined'?BellShared:require('./shared-i18n.js'));
if(typeof module!=='undefined') module.exports=BellNative;
