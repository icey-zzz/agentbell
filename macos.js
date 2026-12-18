// JavaScript for Automation entrypoint. AgentBell.command prepends the shared modules.
ObjC.import('Cocoa');

function createReader(path, logName = '') {
  const fm = $.NSFileManager.defaultManager;
  const limit = 2 * 1024 * 1024;
  let key, feed;

  function read() {
    if (!fm.fileExistsAtPath(path)) {
      key = feed = null;
      return {sessions:[],note:logName?'文件已移走':'等待接入 · 尚未发现 signals.jsonl'};
    }
    const attrs = fm.attributesOfItemAtPathError(path,null);
    if (!ObjC.unwrap(attrs) || ObjC.unwrap(attrs.fileType) !== 'NSFileTypeRegular')
      throw Error('Expected a regular file');
    const size = Number(attrs.fileSize);
    const stamp = [attrs.fileSystemFileNumber,size,attrs.fileModificationDate.timeIntervalSince1970].join('/');
    if (key === stamp && feed) return feed;

    const fd = $.NSFileHandle.fileHandleForReadingAtPath(path);
    if (!ObjC.unwrap(fd)) throw Error('Could not open feed');
    let data;
    try {
      // Include a byte of look-behind so a line at the exact boundary is retained.
      const off = Math.max(0,size-limit-1);
      fd.seekToFileOffset(off);
      data = fd.readDataOfLength(size-off);
      if (Number(data.length) !== size-off) throw Error('File changed during read');
    } finally { fd.closeFile; }
    if (size > limit) {
      const lf = $('\n').dataUsingEncoding($.NSUTF8StringEncoding);
      const range = data.rangeOfDataOptionsRange(lf,0,$.NSMakeRange(0,data.length));
      const start = range.length ? Number(range.location)+1 : Number(data.length);
      data = data.subdataWithRange($.NSMakeRange(start,data.length-start));
    }
    const text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data,$.NSUTF8StringEncoding));
    if (typeof text !== 'string') throw Error('Invalid UTF-8');
    feed = BellMenu.decode(text,size>limit,logName);
    key = stamp;
    return feed;
  }
  return read;
}

function run(argv) {
  const root = argv[0], timing=argv[1]==='--timing-test', testing=timing || argv[1]==='--self-test';
  const app = $.NSApplication.sharedApplication;
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
  const bar = $.NSStatusBar.systemStatusBar;
  const item = bar.statusItemWithLength($.NSVariableStatusItemLength);
  const scratch = testing ? ObjC.unwrap($.NSTemporaryDirectory()) + 'agentbell-' +
    ObjC.unwrap($.NSUUID.UUID.UUIDString) + '.jsonl' : '';
  const file = testing ? scratch : ObjC.unwrap($.NSHomeDirectory())+'/.agentbell/signals.jsonl';
  const read = createReader(file);
  let inbox = new AgentBell.Inbox(), demo = argv[1] === '--demo', step = 0;
  let alerts = !testing && !demo, warning = '', previous = '', timer, current, ticks = 0, simulatedAlerts = 0;
  let target, logs = [], testQuit = false, didQuit = false;

  // Pass arguments directly to Node. No shell evaluation or access to host settings in demo/self-test.
  const node=argv[2];
  function helper(args) {
    if (!node || demo || (testing && args[0]!=='doctor')) throw Error('Unavailable');
    const task=$.NSTask.alloc.init;
    task.launchPath=node;
    if(testing) task.environment=$({HOME:scratch+'-empty',PATH:'/usr/bin:/bin'});
    task.arguments=[root+'/agentbell.cjs',...args,'--json'];
    const pipe=$.NSPipe.pipe;
    task.standardOutput=pipe;
    task.standardError=$.NSFileHandle.fileHandleWithNullDevice;
    task.launch;
    const bytes=pipe.fileHandleForReading.readDataToEndOfFile;
    task.waitUntilExit;
    if(Number(task.terminationStatus)!==0) throw Error('Unavailable');
    return JSON.parse(ObjC.unwrap($.NSString.alloc.initWithDataEncoding(bytes,$.NSUTF8StringEncoding)));
  }
  function hostPicker(hosts) {
    const picker=$.NSPopUpButton.alloc.initWithFramePullsDown($.NSMakeRect(0,0,270,28),false);
    for(const h of hosts) picker.addItemWithTitle(AgentBell.providers[h.source].name);
    const index=hosts.findIndex(h=>h.installed && !h.active && !h.error);
    if(index>=0) picker.selectItemAtIndex(index);
    return picker;
  }
  function dialog(title,body,buttons=['知道了'],accessory) {
    app.activateIgnoringOtherApps(true);
    const alert=$.NSAlert.alloc.init;
    alert.messageText=title;
    alert.informativeText=body;
    if(accessory) alert.accessoryView=accessory;
    for(const label of buttons) alert.addButtonWithTitle(label);
    return Number(alert.runModal)-1000;
  }
  function onboarding(first=false) {
    if(testing || demo) return;
    if(!node) {
      if(!first) dialog('需要 Node.js 22+','连接 Agent 需要 Node。仍可试用演示或查看手选日志。');
      return;
    }
    try {
      const hosts=helper(['doctor']);
      if(first && hosts.some(h=>h.active)) return;
      const summary=hosts.map(h=>AgentBell.providers[h.source].name+'   ·   '+
        (h.installed?'已检测到':'未检测到')+'   ·   '+h.state+
        (h.last?'\n最近采集于 '+new Date(h.last).toLocaleString():'')).join('\n\n');
      const picker=hostPicker(hosts);
      const choice=dialog('AgentBell   /   '+(first?'接入你的第一个 Agent':'接入与诊断'),
        summary+(hosts.some(h=>h.orca)?'\n\n✓ 已有 Orca 配置，会一并保留。':'')+
        '\n\n选择一个来源预览设置。仅在确认后更改。',['关闭','预览配置'],picker);
      if(choice!==1) return;
      const host=hosts[Number(picker.indexOfSelectedItem)];
      if(host.error) {dialog('无法读取配置','请检查 JSON 格式、目录和文件权限。');return;}
      const command=host.managed?'uninstall':'setup';
      const args=[command,'--source',host.source];
      if(!host.managed) {
        const label=dialog('如何显示项目？','仅存于本机定位记录，不会进入信号文件或桌面通知。',['匿名编号','显示目录名','取消']);
        if(label===1) args.push('--project');
        else if(label!==0) return;
      }
      const plan=helper(args);
      if(!plan.changed) {dialog('无需更改',plan.summary);return;}
      if(dialog('确认配置差异',plan.summary,['取消',host.managed?'卸载 AgentBell Hook':'开始接入'])!==1) return;
      helper([...args,'--apply',plan.token]);
      dialog('设置已更新',host.managed?'已处理可匹配的 Hook。请核对手动编辑过的条目，并重新打开会话。':
        '请重新打开会话，按宿主提示审核 Hook。Codex 和 Gemini CLI 可用 /hooks 检查，Antigravity IDE 请查看 Customizations → Hooks。收到首条事件后回到「接入与诊断」核对。');
      refresh();
    } catch {
      dialog('接入未完成','请检查 Node、配置语法、手动接入或预览后的更改。可在终端执行 node agentbell.cjs doctor。');
    }
  }
  function image(name, description) {
    const img = $.NSImage.imageWithSystemSymbolNameAccessibilityDescription(name,description);
    if (!ObjC.unwrap(img)) return null;
    img.template = true;
    return img;
  }
  function menu() {
    const m = $.NSMenu.alloc.initWithTitle('AgentBell');
    m.autoenablesItems = false;
    return m;
  }
  function entry(m, label, action, icon) {
    const e = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent(label,action || null,'');
    if (action) e.target = target;
    e.enabled = !!action;
    if (icon) e.image = image(icon,label);
    m.addItem(e);
    return e;
  }
  let routes={}, routesFor, lastSweep=0;
  const aliases=new Map();
  function requestFocus(sender) {
    const key=ObjC.unwrap(sender.representedObject);
    const row=current.all.find(r=>r.id===key);
    if(!row || demo || logs.length || testing) return;
    try {
      if(helper(['focus',key]).opened) {
        warning=routes[key]?.type==='codex'?'已发送定位请求，请核对 Codex 窗口':'';
        refresh();
        return;
      }
    } catch {}
    dialog('无法安全定位','终端可能还没连接、已关闭或被复用。请稍后重试，或回到 '+AgentBell.providers[row.source].name+' 手动查看 '+row.name+'。');
  }
  function rename(sender) {
    const key=ObjC.unwrap(sender.representedObject);
    if(testing || demo || !current.all.some(r=>r.id===key)) return;
    const alert=$.NSAlert.alloc.init;
    alert.messageText='设置会话别名';
    alert.informativeText='只在本次启动中显示。留空恢复默认名称。';
    const field=$.NSTextField.alloc.initWithFrame($.NSMakeRect(0,0,270,26));
    field.stringValue=aliases.get(key)||'';
    alert.accessoryView=field;
    alert.addButtonWithTitle('取消');alert.addButtonWithTitle('保存');
    app.activateIgnoringOtherApps(true);
    if(Number(alert.runModal)!==1001) return;
    const name=ObjC.unwrap(field.stringValue).trim();
    if(name && !AgentBell.validLabel(name)) {dialog('别名格式不支持','使用 1–32 个字母、汉字、数字、空格、点、横线或下划线。');return;}
    if(name) aliases.set(key,name); else aliases.delete(key);
    refresh();
  }
  function draw(view,now) {
    const prefix = demo ? '演示 ' : '';
    const mode = demo ? '演示模式' : logs.length ? '所选日志' : '本地信号';
    const title = (prefix+view.title).trim();
    const stamp = JSON.stringify([mode,step,alerts,warning,view.summary,view.note,
      view.all.map(r=>[r.id,r.name,r.route,BellMenu.age(r.ts,now),r.state,r.muted,r.reason,r.history.map(e=>[e.kind,e.ts,BellMenu.age(e.ts,now)])])]);
    if (stamp === previous) return;
    const m = menu();
    const desc = mode+' · '+view.summary;
    const button = item.button;
    button.image = image(view.symbol,'AgentBell');
    button.imagePosition = $.NSImageLeft;
    button.title = title ? ' '+title : '';
    button.toolTip = 'AgentBell · '+desc;
    entry(m,'AgentBell   /   '+mode+(demo?'':' · 近 24 小时'));
    entry(m,view.summary);
    if (view.note) entry(m,view.note);
    if (warning) entry(m,warning);
    if (view.rows.length) m.addItem($.NSMenuItem.separatorItem);
    function addSession(parent,r) {
      const provider=AgentBell.providers[r.source||'codex'];
      const agent=provider.mark+' '+provider.name;
      const elapsed=BellMenu.age(r.ts,now);
      const label=[BellMenu.names[r.state],agent,r.name,elapsed].join('   ');
      const row=entry(parent,label,null,BellMenu.symbols[r.state]);
      const sub = menu();
      entry(sub,r.reason);
      if(!demo && !logs.length) {
        const route={codex:'Codex · 实验性',iterm:'iTerm2',orca:'Orca'}[r.route];
        if(route) entry(sub,'回到会话 · '+route,'focus:','arrow.up.forward.app').representedObject=$(r.id);
        else entry(sub,'无法定位 · 请按来源和编号手动查找');
        entry(sub,'设置会话别名…','rename:','pencil').representedObject=$(r.id);
      }
      if(!demo && !logs.length && r.requests) {
        if(r.muted) entry(sub,r.muted);
        for(const [label,action] of [['1 分钟后提醒','snooze:'],['本次忽略','dismiss:']]) {
          const e=entry(sub,label,action);
          e.representedObject=$(r.id);
        }
      }
      sub.addItem($.NSMenuItem.separatorItem);
      for (const e of r.history.slice().reverse()) {
        entry(sub,AgentBell.labels[e.kind]+'    '+BellMenu.age(e.ts,now));
      }
      row.enabled = true;
      row.submenu = sub;
    }
    for(const row of view.rows) addSession(m,row);
    if(view.hidden) {
      const more=entry(m,'全部会话 · '+view.all.length);
      const all=menu();
      for(const row of view.all) addSession(all,row);
      more.enabled=true;
      more.submenu=all;
    }
    m.addItem($.NSMenuItem.separatorItem);
    if (demo) entry(m,BellMenu.demoButtons[step],'advance:','forward.end');
    else {
      if (!logs.length) entry(m,alerts?'关闭桌面提醒':'开启桌面提醒','toggleAlerts:',alerts?'bell.slash':'bell');
      entry(m,'立即刷新','refresh:','arrow.clockwise');
    }
    entry(m,'选择 Codex 日志…','choose:','doc.text');
    if (logs.length || demo) entry(m,'返回本地信号','local:','arrow.uturn.left');
    if (!demo) entry(m,'试用模拟会话','demo:','arrow.left.arrow.right');
    entry(m,'打开网页版演示','openBoard:','safari');
    if(!demo) entry(m,'接入与诊断…','setup:','gearshape');
    entry(m,'接入说明','guide:','questionmark.circle');
    m.addItem($.NSMenuItem.separatorItem);
    entry(m,'退出 AgentBell','quit:','power');
    item.menu = m;
    previous = stamp;
  }
  function mute(sender,snooze) {
    const row=current.all.find(r=>r.id===ObjC.unwrap(sender.representedObject));
    if(!row) return;
    inbox.mute(row,Date.now(),snooze);
    refresh();
  }
  function notify() {
    if (testing) { simulatedAlerts++; return; }
    try {
      const host = Application.currentApplication();
      host.includeStandardAdditions = true;
      host.displayNotification('有会话需要查看，请打开菜单栏铃铛。',{withTitle:'AgentBell'});
    } catch {
      alerts = false;
      warning = '桌面提醒不可用，请查看菜单栏';
    }
  }
  function refresh() {
    const now = demo ? BellMenu.demoTime : Date.now();
    let feed;
    try {
      if (demo) feed = BellMenu.example(step);
      else if (logs.length) {
        feed=BellMenu.combineLogs(logs.map(reader=>{
          try { return reader(); }
          catch { return {sessions:[],note:'无法读取'}; }
        }));
      } else feed=read();
    }
    catch {
      feed = {sessions:[],note:'读取失败 · 请检查信号文件权限与格式'};
      inbox = new AgentBell.Inbox();
    }
    current = BellMenu.snapshot(feed,now,inbox);
    if(!demo && !testing && !logs.length && node) {
      if(feed!==routesFor || now-lastSweep>=60000) {
        try {routes=helper(['targets']);}
        catch {routes={};warning='定位信息不可用，请检查接入与诊断';}
        routesFor=feed;lastSweep=now;
      }
      for(const row of current.all) {
        const target=routes[row.id];
        const label=aliases.get(row.id)||target?.label;
        if(label) row.name=label+' · '+row.id.split(':').pop().slice(0,8);
        row.route=target?.type||'';
      }
    }
    if (!demo && !logs.length && alerts && current.added.length) notify();
    draw(current,now);
  }
  function switchSource(useDemo, paths = []) {
    demo = useDemo;
    logs = paths.map((file,i)=>{
      const filename = file.split('/').pop();
      const suffix = filename.match(/^rollout-.*([0-9a-f]{8})\.jsonl$/i);
      return createReader(file,'日志 '+(i+1)+(suffix?' · '+suffix[1]:''));
    });
    step = 0;
    alerts = false;
    warning = '';
    inbox = new AgentBell.Inbox();
    refresh();
  }
  function choose() {
    const panel = $.NSOpenPanel.openPanel;
    panel.canChooseDirectories = false;
    panel.canChooseFiles = true;
    panel.allowsMultipleSelection = true;
    panel.allowedFileTypes = ['jsonl'];
    panel.showsHiddenFiles = true;
    panel.message = '选择 1 至 8 份 Codex 会话日志。只在本地查看进度，不会发起授权。';
    panel.prompt = '查看进度';
    if (testing) {
      if (Number($.NSModalResponseOK)!==1) throw Error('Unexpected open panel result flag');
      switchSource(false,[scratch]);
      return;
    }
    app.activateIgnoringOtherApps(true);
    if (Number(panel.runModal) !== Number($.NSModalResponseOK)) return;
    const urls=panel.URLs;
    if (!urls.count || urls.count>8) {
      warning='一次最多 8 份日志，已保留当前来源';
      refresh();
      return;
    }
    const paths=[];
    for(let i=0;i<urls.count;i++) paths.push(ObjC.unwrap(urls.objectAtIndex(i).path));
    switchSource(false,paths);
  }
  function advance() {
    step = (step+1) % BellMenu.demoButtons.length;
    if (!step) inbox = new AgentBell.Inbox();
    refresh();
  }
  function quit() {
    // stop() takes effect after AppKit receives the next event. Wake the run
    // loop even if the user does not move the mouse after choosing Quit.
    didQuit = true;
    app.stop(null);
    const wake = $.NSEvent.otherEventWithTypeLocationModifierFlagsTimestampWindowNumberContextSubtypeData1Data2(
      $.NSEventTypeApplicationDefined,$.NSMakePoint(0,0),0,0,0,null,0,0,0);
    app.postEventAtStart(wake,true);
  }
  function openFile(name) {
    if (!testing) $.NSWorkspace.sharedWorkspace.openURL($.NSURL.fileURLWithPath(root+'/'+name));
  }
  const method = fn => ({types:['void',['id']],implementation:fn});
  ObjC.registerSubclass({
    name:'AgentBellMenuActions',superclass:'NSObject',methods:{
      'tick:':method(function(){
        ticks++;
        if (testing && testQuit) {
          item.menu.performActionForItemAtIndex(item.menu.indexOfItemWithTitle('退出 AgentBell'));
        } else if (!demo) refresh();
      }),
      'snooze:':method(function(sender){mute(sender,true);}),
      'dismiss:':method(function(sender){mute(sender,false);}),
      'refresh:':method(refresh),
      'toggleAlerts:':method(function(){ refresh(); alerts=!alerts; warning=''; refresh(); }),
      'advance:':method(advance), 'choose:':method(function(){
        try { choose(); }
        catch { warning='无法打开日志，已保留当前来源'; refresh(); }
      }),
      'local:':method(function(){switchSource(false);}),
      'demo:':method(function(){switchSource(true);}),
      'openBoard:':method(function(){openFile('index.html');}),
      'focus:':method(requestFocus),'rename:':method(rename),
      'setup:':method(function(){onboarding();}),
      'guide:':method(function(){openFile('README.md');}),
      'quit:':method(quit)
    }
  });
  target = $.AgentBellMenuActions.alloc.init;
  function selfTest() {
    const assert = (ok,desc) => { if (!ok) throw Error('AgentBell: '+desc); };
    const click = title => {
      const i = Number(item.menu.indexOfItemWithTitle(title));
      assert(i>=0,'missing menu action '+title);
      item.menu.performActionForItemAtIndex(i);
    };
    const lines = [];
    function signal(kind,pad='') {
      lines.push(JSON.stringify({agentbell:2,source:'claude',kind,session:'012345abcdef',label:'测试',ts:Date.now()}));
      const text = pad + lines.join('\n')+'\n';
      assert($(text).writeToFileAtomicallyEncodingError(scratch,true,$.NSUTF8StringEncoding,null),'write temporary fixture');
    }
    assert(current.note.includes('等待接入'),'missing feed');
    if(node) {
      const probe=helper(['doctor']);
      assert(probe.length===Object.keys(AgentBell.providers).length && probe.every(p=>!p.active && !p.error),'native diagnostic bridge');
      const picker=hostPicker(probe);
      assert(Number(picker.numberOfItems)===4,'all hosts listed');
      picker.selectItemAtIndex(3);
      assert(ObjC.unwrap(picker.titleOfSelectedItem)==='Antigravity','host selection');
    }
    if(timing) {
      // Use the production timer, scratch file and real status button. Do not post a system alert.
      alerts=true;
      function measure(kind,expected) {
        const start=Date.now();
        signal(kind);
        while(current.title!==expected && Date.now()-start<5000)
          $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(.05));
        const elapsed=Date.now()-start;
        assert(elapsed<=5000 && current.title===expected &&
          ObjC.unwrap(item.button.title).trim()===expected,'production timer '+kind);
        return elapsed;
      }
      const shown=measure('PermissionPrompt','1'), cleared=measure('PostToolUse','');
      assert(simulatedAlerts===1,'one simulated alert');
      return 'PASS synthetic input · native 3 s timer · visible '+shown+' ms · retracted '+cleared+' ms';
    }
    click('试用模拟会话');
    assert(current.title==='3' && current.rows.length===6,'demo scenes');
    click('模拟新授权请求');
    assert(current.title==='4','new request');
    click('模拟工具返回');
    assert(current.title==='3','tool result');
    click('模拟任务结束');
    assert(current.counts.done===2,'task ended');
    signal('PermissionPrompt');
    click('返回本地信号');
    assert(current.title==='1' && !current.added.length,'no replay on attach');
    click('开启桌面提醒');
    signal('PostToolUse');
    click('立即刷新');
    assert(current.counts.busy===1 && simulatedAlerts===0,'resolved');
    signal('PermissionPrompt');
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(.45));
    assert(ticks>0 && simulatedAlerts===1 && current.title==='1','poll and deduplicate');
    assert(ObjC.unwrap(item.button.title).trim()==='1','actual status button count');
    assert(item.menu.itemAtIndex(3).submenu.numberOfItems>=3,'session details');
    const sub=item.menu.itemAtIndex(3).submenu;
    sub.performActionForItemAtIndex(sub.indexOfItemWithTitle('本次忽略'));
    assert(current.title==='' && current.rows[0].state==='wait','dismiss without approving');
    signal('Stop','中'.repeat(720000)+'\n');
    click('立即刷新');
    assert(current.counts.done===1 && current.note.includes('2 MiB'),'read bounded tail');
    click('关闭桌面提醒');
    assert(!alerts,'toggle off');
    const log = JSON.stringify({type:'event_msg',timestamp:new Date().toISOString(),payload:{type:'task_started'}});
    assert($(log).writeToFileAtomicallyEncodingError(scratch,true,$.NSUTF8StringEncoding,null),'write temporary rollout');
    click('选择 Codex 日志…');
    assert(current.counts.busy===1 && current.rows[0].name==='日志 1','rollout selection');
    assert(Number(item.menu.indexOfItemWithTitle('开启桌面提醒'))===-1,'progress-only mode');
    testQuit = true;
    app.run;
    assert(didQuit,'actual run loop and Quit');
    return 'PASS AgentBell macOS · menu actions, timer, hook feed, dedup, bounded UTF-8, rollout import, simulated notification, Quit';
  }
  try {
    refresh();
    timer = $.NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(
      testing && !timing ? 0.1 : 3,target,'tick:',null,true);
    if (testing) return selfTest();
    if(!demo) onboarding(true);
    app.run;
  } finally {
    if (timer) timer.invalidate;
    bar.removeStatusItem(item);
    if (testing) $.NSFileManager.defaultManager.removeItemAtPathError(scratch,null);
  }
}
