// JavaScript for Automation entrypoint. AgentBell.command prepends the shared modules.
ObjC.import('Cocoa');

let digestBound=false;
function sha256(data,length=32) {
  if(!digestBound) {
    ObjC.bindFunction('CC_SHA256',['void *',['void *','unsigned int','void *']]);
    digestBound=true;
  }
  const result=$.NSMutableData.dataWithLength(32);
  $.CC_SHA256(data.bytes,data.length,result.mutableBytes);
  const bytes=result.bytes;
  let key='';
  for(let i=0;i<length;i++) key+=bytes[i].toString(16).padStart(2,'0');
  return key;
}

// Compare a rollout turn to the existing Hook pseudonym entirely in memory.
// Never pass the original identifier in process arguments or write it to disk.
function turnKey(value) {
  try {return sha256($(value).dataUsingEncoding($.NSUTF8StringEncoding),6);}
  catch {return '';}
}

// Only inspect the desktop scripts supplied by our launcher. Never execute
// the on-disk copy, follow a symlink or read an unbounded replacement file.
function desktopDigest(root,files) {
  if(!files.length) return '';
  try {
    const bundle=$.NSMutableData.dataWithLength(0);
    for(const name of files) {
      if(!/^[a-z0-9_-]+\.js$/i.test(name)) return '';
      const path=root+'/'+name;
      const attrs=$.NSFileManager.defaultManager.attributesOfItemAtPathError(path,null);
      if(!ObjC.unwrap(attrs) || ObjC.unwrap(attrs.fileType)!=='NSFileTypeRegular') return '';
      const size=Number(attrs.fileSize);
      if(!size || size+Number(bundle.length)>2*1024*1024) return '';
      const file=$.NSFileHandle.fileHandleForReadingAtPath(path);
      if(!ObjC.unwrap(file)) return '';
      try {
        const data=file.readDataOfLength(size+1);
        if(Number(data.length)!==size) return '';
        bundle.appendData(data);
      } finally {file.closeFile;}
    }
    return sha256(bundle);
  } catch {return '';}
}

function createReader(path, logName = '', follow = false, decodeIndex = null) {
  const fm = $.NSFileManager.defaultManager;
  const limit = (follow ? 16 : 2) * 1024 * 1024;
  let key, feed, inode, cursor = 0;

  function read() {
    if (!fm.fileExistsAtPath(path)) {
      key = feed = null;
      if(decodeIndex) return new Map();
      return {sessions:[],note:logName?'文件已移走':'等待接入 · 尚未发现 signals.jsonl'};
    }
    const attrs = fm.attributesOfItemAtPathError(path,null);
    if (!ObjC.unwrap(attrs) || ObjC.unwrap(attrs.fileType) !== 'NSFileTypeRegular')
      throw Error('Expected a regular file');
    const size = Number(attrs.fileSize);
    const stamp = [attrs.fileSystemFileNumber,size,attrs.fileModificationDate.timeIntervalSince1970].join('/');
    if (key === stamp && feed) return feed;

    const identity=String(attrs.fileSystemFileNumber);
    const append=follow && feed && inode===identity && size>cursor && size-cursor<=limit;
    if(append && feed.child) return feed;
    const fd = $.NSFileHandle.fileHandleForReadingAtPath(path);
    if (!ObjC.unwrap(fd)) throw Error('Could not open feed');
    let data;
    try {
      // Include a byte of look-behind so a line at the exact boundary is retained.
      const off = append ? cursor : Math.max(0,size-limit-1);
      if(logName && !append && off>0) {
        const head=fd.readDataOfLength(128*1024);
        const lf=$('\n').dataUsingEncoding($.NSUTF8StringEncoding);
        const end=head.rangeOfDataOptionsRange(lf,0,$.NSMakeRange(0,head.length));
        if(end.length && AgentBell.childHeader(ObjC.unwrap($.NSString.alloc.initWithDataEncoding(
          head.subdataWithRange($.NSMakeRange(0,Number(end.location)+1)),$.NSUTF8StringEncoding)))) {
          key=stamp;
          return feed={sessions:[],note:'',child:true};
        }
      }
      fd.seekToFileOffset(off);
      data = fd.readDataOfLength(size-off);
      if (Number(data.length) !== size-off) throw Error('File changed during read');
    } finally { fd.closeFile; }
    if (!append && size > limit) {
      const lf = $('\n').dataUsingEncoding($.NSUTF8StringEncoding);
      const range = data.rangeOfDataOptionsRange(lf,0,$.NSMakeRange(0,data.length));
      const start = range.length ? Number(range.location)+1 : Number(data.length);
      data = data.subdataWithRange($.NSMakeRange(start,data.length-start));
    }
    let next=size;
    if(follow && data.length) {
      // A writer can pause in the middle of a JSON record or a UTF-8 character.
      const lf = $('\n').dataUsingEncoding($.NSUTF8StringEncoding);
      const last=data.rangeOfDataOptionsRange(lf,$.NSDataSearchBackwards,$.NSMakeRange(0,data.length));
      const end=last.length ? Number(last.location)+1 : 0;
      next-=Number(data.length)-end;
      data=data.subdataWithRange($.NSMakeRange(0,end));
    }
    const text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data,$.NSUTF8StringEncoding));
    if (typeof text !== 'string') throw Error('Invalid UTF-8');
    if(decodeIndex) feed=decodeIndex(text);
    else if(follow) {
      const previous=append ? feed.sessions[0]?.events || [] : [];
      feed=BellMenu.followTurn(previous,text,logName,!append && size>limit);
      inode=identity;
      cursor=next;
    } else feed = BellMenu.decode(text,size>limit,logName);
    key = stamp;
    return feed;
  }
  return read;
}

function run(argv) {
  const t=BellNative.t;
  const currentPath=argv[1]==='--current' ?
    ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('AGENTBELL_CURRENT_LOG')) : '';
  if(argv[1]==='--current' && !currentPath) throw Error('No current session found. 没有找到当前会话。');
  const root = argv[0], timing=argv[1]==='--timing-test', testing=timing || argv[1]==='--self-test';
  const app = $.NSApplication.sharedApplication;
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
  const bar = $.NSStatusBar.systemStatusBar;
  const item = bar.statusItemWithLength($.NSVariableStatusItemLength);
  // Avoid inheriting another osascript menu extra's generic Item-0 identity.
  item.autosaveName=testing?'AgentBell-SelfTest':'AgentBell';
  // A 1 → 0 transition should not nudge adjacent menu extras.
  item.button.font = $.NSFont.monospacedDigitSystemFontOfSizeWeight(13,0);
  const scratch = testing ? ObjC.unwrap($.NSTemporaryDirectory()) + 'agentbell-' +
    ObjC.unwrap($.NSUUID.UUID.UUIDString) + '.jsonl' : '';
  const file = testing ? scratch : ObjC.unwrap($.NSHomeDirectory())+'/.agentbell/signals.jsonl';
  const read = createReader(file);
  const codexHome=testing ? scratch+'-home' :
    ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('CODEX_HOME')) ||
    ObjC.unwrap($.NSHomeDirectory())+'/.codex';
  const logIds=new Map(), logKeys=new Map(), logAliases=new Map();
  function rememberLog(key,id,file) {
    logIds.set(key,id);
    const digest=turnKey(file);
    if(digest) logKeys.set(key,'log:'+digest);
  }
  let readTitles;
  let inbox = new AgentBell.Inbox(), demo = argv[1] === '--demo', step = 0;
  let alerts = !testing && !demo, warning = '', previous = '', timer, current, ticks = 0, simulatedAlerts = 0;
  let target, actionsMenu, logs = [], following=false, recent=false, testQuit = false, didQuit = false;

  // Pass arguments directly to Node. No shell evaluation or access to host settings in demo/self-test.
  const node=argv[2];
  function helper(args) {
    if (!node || demo || (testing && !['doctor','recent','targets'].includes(args[0]))) throw Error('Unavailable');
    const task=$.NSTask.alloc.init;
    task.launchPath=node;
    if(testing) task.environment=$({HOME:scratch+'-empty',CODEX_HOME:codexHome,PATH:'/usr/bin:/bin'});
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
    for(const h of hosts) picker.addItemWithTitle(t(AgentBell.providers[h.source].name));
    const index=hosts.findIndex(h=>h.installed && !h.active && !h.error);
    if(index>=0) picker.selectItemAtIndex(index);
    return picker;
  }
  function dialog(title,body,buttons=['知道了'],accessory) {
    app.activateIgnoringOtherApps(true);
    const alert=$.NSAlert.alloc.init;
    alert.messageText=t(title);
    alert.informativeText=t(body);
    if(accessory) alert.accessoryView=accessory;
    for(const label of buttons) alert.addButtonWithTitle(t(label));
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
      for(const h of hosts) if(h.source==='gemini-app' && h.active)
        h.state=BellDesktop.probe(true).status;
      const summary=hosts.map(h=>t(AgentBell.providers[h.source].name)+'   ·   '+
        t(h.installed?'已检测到':'未检测到')+'   ·   '+t(h.state)+
        (h.last?'\n'+t('最近采集于')+' '+new Date(h.last).toLocaleString(BellNative.english?'en':'zh-CN'):'')).join('\n\n');
      const picker=hostPicker(hosts);
      const choice=dialog('AgentBell   /   '+t(first?'接入你的第一个 Agent':'接入与诊断'),
        summary+(hosts.some(h=>h.orca)?'\n\n'+t('✓ 已有 Orca 配置，会一并保留。'):'')+
        '\n\n'+t('选择一个来源预览设置。仅在确认后更改。'),['关闭','预览配置'],picker);
      if(choice!==1) return;
      const host=hosts[Number(picker.indexOfSelectedItem)];
      if(host.error) {dialog('无法读取配置','请检查 JSON 格式、目录和文件权限。');return;}
      const command=host.managed?'uninstall':'setup';
      const args=[command,'--source',host.source];
      if(!host.managed && host.source!=='gemini-app') {
        const label=dialog('没有会话标题时显示什么？','默认显示宿主提供的标题或摘要。可在设置中关闭「显示会话标题」，只显示编号。项目名仅保存到本机定位记录。',['匿名编号','显示目录名','取消']);
        if(label===1) args.push('--project');
        else if(label!==0) return;
      }
      const plan=helper(args);
      if(!plan.changed) {dialog('无需更改',BellNative.preview(plan.summary));return;}
      if(dialog('确认配置差异',BellNative.preview(plan.summary),['取消',host.managed?'断开接入':'开始接入'])!==1) return;
      helper([...args,'--apply',plan.token]);
      desktopCheck=0;
      dialog('设置已更新',host.source==='gemini-app'?(host.managed?'已停用桌面观察。':'只观察生成指示。请在系统设置 → 隐私与安全性 → 辅助功能中自行核对运行 AgentBell 的宿主，重启后检查接入与诊断。'):
        host.source==='pi'?'请在 Pi 中运行 /reload 或重启 Pi。':
        host.managed?'已处理可匹配的 Hook。请核对手动编辑过的条目，并重新打开会话。':
        host.source.startsWith('trae')?'请在对应的 TRAE 中启用全局 Hook 后开启新会话。':
        '请重新打开会话，按宿主提示审核 Hook。Codex 和 Gemini CLI 可用 /hooks 检查，Antigravity IDE 请查看 Customizations → Hooks。收到首条事件后回到「接入与诊断」核对。');
      refresh();
    } catch {
      dialog('接入未完成','请检查 Node、配置语法、手动接入或预览后的更改。可在终端执行 node agentbell.cjs doctor。');
    }
  }
  const artwork=new Map();
  // Draw inside a fresh image. The plain cat is shared with idle and dismissed states.
  function dottedCat(icon,size) {
    const marked=$.NSImage.alloc.initWithSize($.NSMakeSize(size,size));
    marked.lockFocus;
    try {
      icon.drawInRect($.NSMakeRect(0,0,size,size));
      $.NSColor.colorWithSRGBRedGreenBlueAlpha(0.16,0.08,0.06,1).setFill;
      $.NSBezierPath.bezierPathWithOvalInRect($.NSMakeRect(size-7,size-7,7,7)).fill;
      $.NSColor.colorWithSRGBRedGreenBlueAlpha(1,0.49,0.04,1).setFill;
      $.NSBezierPath.bezierPathWithOvalInRect($.NSMakeRect(size-6,size-6,5,5)).fill;
    } finally {marked.unlockFocus;}
    return marked;
  }
  function iconFor(name,size,waiting=false) {
    if(!Object.hasOwn(AgentBell.providers,name) && !['agentbell','left','right'].includes(name)) return null;
    name=AgentBell.providers[name]?.icon||name;
    const key=name+size+(waiting?'-waiting':'');
    if(waiting && !artwork.has(key)) {
      const plain=iconFor(name,size);
      if(!plain) return null;
      try {artwork.set(key,dottedCat(plain,size));}
      catch {artwork.set(key,plain);}
    }
    if(!artwork.has(key)) {
      const icon=$.NSImage.alloc.initWithContentsOfFile(root+'/icons/'+name+'.png');
      if(!ObjC.unwrap(icon)) return null;
      icon.size=$.NSMakeSize(size,size);
      artwork.set(key,icon);
    }
    return artwork.get(key);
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
  function entry(m, label, action, icon, literal=false) {
    if(!literal) label=t(label);
    const e = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent(label,action || null,'');
    if (action) e.target = target;
    e.enabled = !!action;
    if (icon) e.image = image(icon,label);
    m.addItem(e);
    return e;
  }
  // A single delivery path per prompt. Hover timers run only while a transition is pending.
  // A separate preferences domain keeps presentation choices out of the osascript host.
  const defaults=testing ? null : $.NSUserDefaults.alloc.initWithSuiteName('app.agentbell.desktop');
  // Self-tests use an explicit baseline, independent of the user's locale and defaults.
  const systemLanguage=ObjC.unwrap($.NSLocale.preferredLanguages.firstObject);
  let liveLanguage=testing?'zh':BellNative.select(ObjC.unwrap(defaults.stringForKey('language')),systemLanguage);
  BellNative.use(liveLanguage);
  const finderLaunch=!testing && ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('AGENTBELL_FINDER'))==='1';
  let lastOpen='';
  let saved,marks;
  if(defaults) {
    try { saved=JSON.parse(ObjC.unwrap(defaults.stringForKey('island'))); } catch {}
    try { marks=JSON.parse(ObjC.unwrap(defaults.stringForKey('seen'))); } catch {}
  }
  const localList=new AgentBell.SessionList(marks);
  let demoList=new AgentBell.SessionList(),lastClosed=0,viewing=false;
  let lastSaved=JSON.stringify(marks || []),lastPruned=0;
  function saveMarks(now) {
    if(demo || !defaults) return;
    const data=JSON.stringify(localList.records(now));
    if(data!==lastSaved) defaults.setObjectForKey($(data),'seen');
    lastSaved=data;
    lastPruned=now;
  }
  function markSeen(row) {
    if((demo?demoList:localList).mark(row)) saveMarks(Date.now());
  }
  const sheet=new BellIsland.State(saved), demoResolved=new Set();
  const livePrefs=sheet.prefs;
  if(demo) sheet.prefs=BellIsland.preferences();
  // The launch flag previews the menu bar without overwriting the saved placement.
  let menuLaunch=argv[3]==='--menu';
  let island, islandTimer, islandMode=!menuLaunch && sheet.prefs.island, islandNotices=0;
  alerts=alerts && sheet.prefs.alerts;
  function saveSettings() {
    if(!defaults || demo) return;
    defaults.setObjectForKey($(JSON.stringify(BellIsland.preferences(sheet.prefs))),'island');
  }
  function hasIsland() {return islandMode || sheet.open;}
  let settingsFromList=false, menuFallback=false;
  // A refresh of session activity must never re-read the scripts.
  const runningDigest=argv[4], scripts=argv.slice(5);
  let version;
  function checkVersion() {
    version=BellIsland.versionInfo(runningDigest,desktopDigest(root,scripts));
  }
  function openSettings() {
    settingsFromList=sheet.open && !sheet.settings;
    checkVersion();
    sheet.configure();
    paintIsland();
    scheduleIsland();
  }
  // Reveal the only entry point on launch or placement change, never on a poll.
  function revealMenuOnly() {
    if(!islandMode && !item.visible) item.visible=true;
  }
  function setPlacement(useIsland,fromSettings=false) {
    if(!fromSettings) hideIsland();
    if(!demo) menuLaunch=false;
    islandMode=sheet.prefs.island=useIsland;
    revealMenuOnly();
    saveSettings();
    refresh();
  }
  function applySetting(action) {
    const p=sheet.prefs;
    if(action==='language-en' || action==='language-zh') {
      const language=action.slice(-2);
      BellNative.use(language);
      if(!demo) {
        liveLanguage=language;
        if(defaults) defaults.setObjectForKey($(language),'language');
      }
      refresh();
      return;
    }
    if(action==='view-island' || action==='view-menu') {
      setPlacement(action==='view-island',true);
      return;
    } else if(action==='hover' || action==='motion' || (action==='finishAlert' && logs.length) || (action==='titles' && !demo)) {
      const key=action==='finishAlert'?'finish':action;
      p[key]=!p[key];
      if(action==='titles') {routesFor=null;routes={};seenTitles.clear();}
    } else if(action.startsWith('delay-') && BellIsland.delays.includes(Number(action.slice(6)))) {
      p.delay=Number(action.slice(6));
    } else if(!logs.length && !demo && action==='alerts') {
      alerts=p.alerts=!alerts;
      warning='';
    } else if(/^(idle|keep|limit)-\d+$/.test(action)) {
      const [key,value]=action.split('-');
      if(!AgentBell.windows[key].includes(Number(value))) return;
      p[key]=Number(value);
      sheet.page=0;
    } else return;
    saveSettings();
    refresh();
  }
  function scheduleIsland() {
    if(islandTimer) { islandTimer.invalidate; islandTimer=null; }
    if(hasIsland() && sheet.due)
      islandTimer=$.NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(
        Math.max(0.01,(sheet.due-Date.now())/1000),target,'islandTick:',null,false);
  }
  function hideIsland() {
    sheet.reset();
    if(islandTimer) {islandTimer.invalidate;islandTimer=null;}
    if(island) island.hide();
  }
  function paintIsland() {
    const manual=sheet.open && !sheet.settings && !sheet.automatic;
    if(manual && !viewing) {
      const until=demo?BellMenu.demoTime:Date.now();
      sheet.away=demo?{since:until-42*60000,until}:
        (!logs.length || recent) && lastClosed?{since:lastClosed,until}:null;
      viewing=true;
    } else if(!sheet.open && viewing) {
      lastClosed=Date.now();
      viewing=false;
      sheet.away=null;
    }
    if(!hasIsland()) {hideIsland();return;}
    try {
      if(!island) island=createIslandPanel(target,iconFor,item.button);
      island.display(sheet,current,demo,demo?BellMenu.demoTime:Date.now(),{
        testing,alerts,islandMode,following,peers,recent,version
      });
    } catch(error) {
      if(testing) throw error;
      islandMode=false;
      hideIsland();
      revealMenuOnly();
      menuFallback=true;
      warning='面板不可用，请从菜单栏查看会话';
      if(actionsMenu) item.menu=actionsMenu;
    }
  }
  function hoverIsland(inside) {
    if(!hasIsland()) return;
    sheet.hover(inside,Date.now());
    scheduleIsland();
  }
  function showIsland(tab,manual=false) {
    if(!hasIsland() && !manual) return;
    sheet.expand(tab || BellIsland.defaultTab(current),Date.now());
    paintIsland();
    scheduleIsland();
  }
  function statusClick() {
    if(sheet.open && (!islandMode || (sheet.tab!=='todo' && !sheet.settings))) {
      sheet.collapse();
      paintIsland();
      scheduleIsland();
      return;
    }
    refresh();
    showIsland(null,true);
  }
  // Finder launches run independently of a terminal. A second open should
  // reveal the original panel, never toggle it closed or reset its source.
  function revealFromFinder(request) {
    if(!request || request===lastOpen) return;
    lastOpen=request;
    revealMenuOnly();
    if(!sheet.open) showIsland(null,true);
    else {
      if(sheet.settings) checkVersion();
      sheet.interact(Date.now());
      paintIsland();
      scheduleIsland();
    }
  }
  function checkFinder() {
    if(finderLaunch) revealFromFinder(ObjC.unwrap(defaults.stringForKey('openRequest')));
  }
  function showActions(sender) {
    // JXA bridges a JavaScript null as NSNull, which is not a menu item.
    actionsMenu.popUpMenuPositioningItemAtLocationInView(actionsMenu.itemAtIndex(0),$.NSMakePoint(0,0),sender);
  }
  function actOnIsland(sender) {
    const item=island?.buttons.get(Number(sender.tag));
    if(!item || !hasIsland()) return;
    const {action,row}=item;
    if(action==='more') {showActions(sender);return;}
    if(action==='recent') {showRecent();return;}
    if(action==='settings') {openSettings();return;}
    if(sheet.settings) {
      if(action==='checkVersion') {
        checkVersion();
        paintIsland();
      } else if(action==='setup') {
        hideIsland();
        onboarding();
        refresh();
      } else if(action==='return' || action==='collapse') {
        if(action==='return' && settingsFromList) {
          sheet.settings=false;
          sheet.interact(Date.now());
          paintIsland();
          scheduleIsland();
        }
        else if(!islandMode) hideIsland();
        else if(action==='return') showIsland();
        else {sheet.collapse();paintIsland();scheduleIsland();}
      } else applySetting(action);
      return;
    }
    if(action==='advance') {advance();return;}
    if(action==='setup') {sheet.collapse();paintIsland();onboarding();return;}
    if(action==='expand') {showIsland();return;}
    if(action==='active' || action==='all' || action==='todo') {showIsland(action);return;}
    sheet.interact(Date.now());
    scheduleIsland();
    if(action==='collapse') sheet.collapse();
    if(action==='back') sheet.detail='';
    if(action==='prev' || action==='next') sheet.page+=action==='next'?1:-1;
    if(row) {
      // Re-read before a click, including changes that landed between polls.
      refresh();
      const latest=current.all.find(r=>r.id===row.id) ||
        (sheet.detail===row.id && current.inspected?.id===row.id && current.inspected);
      if(!BellIsland.accepts(row,latest,action,current.readOnly)) return;
      if(action==='file' && latest.closable && !latest.muted && !latest.reminder) {
        markSeen(latest);
        refresh();
      } else if(action==='visit' || action==='progress') {
        if(action==='progress' || demo || !latest.route) {
          sheet.detail=row.id;
          if(latest.unread) {markSeen(latest);refresh();}
        }
        else {
          sheet.collapse();
          paintIsland();
          focusRow(latest);
        }
      } else if(action==='finish' && demo && latest.state==='wait') {
        sheet.detail='';
        if(row.id==='check') step=2;
        else demoResolved.add(row.id);
        refresh();
      } else if(action==='restore' && latest.muted) {
        inbox.restore(latest);
        refresh();
      } else if((action==='snooze' || action==='dismiss') && BellIsland.pending(latest)) {
        inbox.mute(latest,Date.now(),action==='snooze');
        refresh();
      }
    }
    paintIsland();
    scheduleIsland();
  }
  let routes={}, routesFor, routeScope='', lastSweep=0, peers=false;
  const aliases=new Map(), seenTitles=new Map();
  function requestFocus(sender) {
    const [key,binding]=JSON.parse(ObjC.unwrap(sender.representedObject));
    refresh();
    focusRow(current.all.find(r=>r.routeKey===key && r.binding===binding));
  }
  function focusRow(row) {
    if(!row?.route || !row.binding || !row.routeKey || demo || testing) return;
    try {
      if(row.route==='app') {
        // App focus does not mean that this particular result was seen.
        const valid=row.source==='gemini-app'?desktopEnabled:helper(['targets','--bind'])[row.id]?.app===row.app;
        if(valid && BellDesktop.activate(row)) return;
      } else if(helper(['focus',row.routeKey,'--expect='+row.binding]).opened) {
        if(row.unread) markSeen(row);
        warning=row.route==='codex'?'已发送定位请求，请核对 Codex 窗口':'';
        refresh();
        return;
      }
    } catch {}
    routesFor=null;
    lastSweep=0;
    dialog('无法安全定位',BellNative.english?'Session unavailable or terminal reused. Find '+row.name+' in '+t(AgentBell.providers[row.source].name)+'.':'会话可能已关闭或移动，或终端已被复用。请回到 '+AgentBell.providers[row.source].name+' 手动查看 '+row.name+'。');
    refresh();
  }
  function rename(sender) {
    const key=ObjC.unwrap(sender.representedObject);
    if(testing || demo || !current.all.some(r=>r.id===key)) return;
    const alert=$.NSAlert.alloc.init;
    alert.messageText=t('设置会话别名');
    alert.informativeText=t('只在本次启动中显示。留空恢复默认名称。');
    const names=logs.length ? logAliases : aliases;
    const field=$.NSTextField.alloc.initWithFrame($.NSMakeRect(0,0,270,26));
    field.stringValue=names.get(key)||'';
    alert.accessoryView=field;
    alert.addButtonWithTitle(t('取消'));alert.addButtonWithTitle(t('保存'));
    app.activateIgnoringOtherApps(true);
    if(Number(alert.runModal)!==1001) return;
    const name=ObjC.unwrap(field.stringValue).trim();
    if(name && !AgentBell.validLabel(name)) {dialog('别名格式不支持','使用 1–32 个字母、汉字、数字、空格、点、横线或下划线。');return;}
    if(name) names.set(key,name); else names.delete(key);
    refresh();
  }
  function draw(view,now) {
    const mode = t(demo ? '演示模式' : recent ? '近期会话 · 只读' : peers ? 'Codex 与其他助手 · 只读' : following ? '当前会话 · 只读' : logs.length ? '所选日志' : '本地信号');
    const badge = BellMenu.badge(view,islandMode,demo,t);
    const stamp = JSON.stringify([mode,step,alerts,islandMode,badge.text,view.waiting,warning,view.summary,view.note,sheet.prefs.titles,
      view.all.map(r=>[r.id,r.name,r.short,r.route,r.routeKey,r.binding,BellMenu.age(r.ts,now),r.state,r.muted,r.reason,r.notice,r.history.map(e=>[e.kind,e.ts,BellMenu.age(e.ts,now)])])]);
    if (stamp === previous) return;
    const m = menu();
    const button = item.button;
    button.image = iconFor('agentbell',20,view.waiting) || image(view.symbol,'AgentBell');
    button.imagePosition = $.NSImageLeft;
    button.title = badge.text ? '\u2009'+badge.text : '';
    button.toolTip = 'AgentBell · '+badge.label+' · '+mode+'\n'+view.summary+'\n'+t('点击查看会话');
    button.accessibilityLabel = 'AgentBell · '+badge.label+' · '+mode;
    entry(m,'AgentBell   /   '+mode+(demo?'':' · '+t('近 24 小时')));
    entry(m,view.summary);
    if (view.note) entry(m,BellNative.note(view.note));
    if (warning) entry(m,warning);
    function addSession(parent,r) {
      const provider=AgentBell.providers[r.source||'codex'];
      const agent=t(r.sourceName||provider.name);
      const elapsed=BellNative.duration(BellMenu.age(r.ts,now));
      const label=[t(BellMenu.names[r.state]),agent,r.short?r.name+' · '+r.short:r.name,elapsed].join('   ');
      const row=entry(parent,label,null,null,true);
      row.image=iconFor(r.source,17) || image(BellMenu.symbols[r.state],agent);
      const sub = menu();
      entry(sub,r.reason);
      entry(sub,t('提醒')+' · '+t(r.notice));
      if(!demo) {
        const route={codex:t('Codex · 实验性'),iterm:'iTerm2',orca:'Orca',app:agent}[r.route];
        if(route) entry(sub,t(r.route==='app'?'切回应用':'回到会话')+' · '+route,'focus:','arrow.up.forward.app').representedObject=$(JSON.stringify([r.routeKey,r.binding]));
        else entry(sub,'无法定位 · 请按来源和编号手动查找');
      }
      if(!demo && sheet.prefs.titles)
        entry(sub,'设置会话别名…','rename:','pencil').representedObject=$(r.id);
      if(!demo && !logs.length && r.requests) {
        if(r.muted) entry(sub,r.muted);
        for(const [label,action] of [['1 分钟后提醒','snooze:'],['本次忽略','dismiss:']]) {
          const e=entry(sub,label,action);
          e.representedObject=$(r.id);
        }
      }
      sub.addItem($.NSMenuItem.separatorItem);
      for (const e of r.history.slice().reverse()) {
        entry(sub,t(AgentBell.labels[e.kind])+'    '+BellNative.duration(BellMenu.age(e.ts,now)));
      }
      row.enabled = true;
      row.submenu = sub;
    }
    if(view.all.length) {
      m.addItem($.NSMenuItem.separatorItem);
      const more=entry(m,t('会话操作')+' · '+view.all.length,null,'clock');
      const all=menu();
      for(const row of view.all) addSession(all,row);
      more.enabled=true;
      more.submenu=all;
    }
    m.addItem($.NSMenuItem.separatorItem);
    entry(m,'设置…','settings:','gearshape');
    entry(m,islandMode?'仅用菜单栏':'显示灵动岛','islandMode:',islandMode?'menubar.rectangle':'rectangle.topthird.inset.filled');
    if (demo) entry(m,BellMenu.demoButtons[step],'advance:','forward.end');
    else {
      if (!logs.length) entry(m,alerts?'关闭桌面提醒':'开启桌面提醒','toggleAlerts:',alerts?'bell.slash':'bell');
      entry(m,'立即刷新','refresh:','arrow.clockwise');
    }
    entry(m,'选择 Codex 日志…','choose:','doc.text');
    if(view.canDiscover) entry(m,'汇总近 24 小时（只读）','recent:','clock');
    if(currentPath && !following) entry(m,'只看当前 Codex 会话','current:','doc.text');
    if(logs.length && !recent) entry(m,peers?'仅看所选 Codex 会话':'同时显示其他助手（只读）','peers:','rectangle.stack');
    if (logs.length || demo) entry(m,'返回本地信号','local:','arrow.uturn.left');
    if (!demo) entry(m,'试用模拟会话','demo:','arrow.left.arrow.right');
    entry(m,'打开网页版演示','openBoard:','safari');
    if(!demo) entry(m,'接入与诊断…','setup:','stethoscope');
    entry(m,'接入说明','guide:','questionmark.circle');
    m.addItem($.NSMenuItem.separatorItem);
    entry(m,'退出 AgentBell','quit:','power');
    // Attaching a menu intercepts native button clicks. Keep it behind More
    // unless creating the panel failed and this is the only way to quit.
    actionsMenu=m;
    if(menuFallback) item.menu=m;
    previous = stamp;
  }
  function mute(sender,snooze) {
    const row=current.all.find(r=>r.id===ObjC.unwrap(sender.representedObject));
    if(!row) return;
    inbox.mute(row,Date.now(),snooze);
    refresh();
  }
  function notify() {
    if (testing) { simulatedAlerts++; return 'system'; }
    try {
      const host = Application.currentApplication();
      host.includeStandardAdditions = true;
      host.displayNotification(t('有会话需要查看，请点击菜单栏的小猫。'),{withTitle:'AgentBell'});
      return 'system';
    } catch {
      alerts = false;
      warning = '桌面提醒不可用，请查看菜单栏';
      return 'systemError';
    }
  }
  // Reuse each rollout's incremental reader. Rediscover newly created logs
  // less often than we poll open sessions. Keep paths in memory only.
  let recentReaders=new Map(),hiddenLogs=new Set(),scanAt=0;
  function readRecent() {
    const now=Date.now();
    if(now>=scanAt || now<scanAt-12000) {
      const next=new Map();
      let files;
      try {
        const scan=helper(['recent','--with-hidden-keys']);
        files=scan.files;
        hiddenLogs=new Set(scan.hidden);
      }
      catch {return {sessions:[],hidden:hiddenLogs,note:'近期 Codex 日志读取失败，仍显示已接入的助手'};}
      for(const {key,file} of files) {
        const id=BellMenu.logThread(file,codexHome);
        if(!id || !/^codex:[a-f0-9]{12}$/.test(key)) continue;
        const existing=recentReaders.get(key);
        next.set(key,existing?.file===file ? existing : {id,file,read:createReader(file,key,true)});
      }
      if(next.size!==recentReaders.size || [...next].some(([k,r])=>recentReaders.get(k)!==r)) {
        readTitles=null;
        logIds.clear();
        logKeys.clear();
        for(const [key,r] of next) rememberLog(key,r.id,r.file);
      }
      recentReaders=next;
      scanAt=now+12000;
    }
    const sessions=[];
    let missed=0;
    for(const [key,reader] of recentReaders) {
      try {
        const feed=reader.read();
        if(feed.child) {hiddenLogs.add(key);continue;}
        if(feed.note) missed++;
        const log=feed.sessions[0];
        if(log) sessions.push({...log,name:'会话 · '+key.slice(6,14)});
      } catch {missed++;}
    }
    return {sessions,hidden:hiddenLogs,note:missed?missed+' 份日志进度不完整':''};
  }
  let desktopCheck=0,desktopEnabled=false,geminiSince=0;
  const desktopFile=ObjC.unwrap($.NSHomeDirectory())+'/.agentbell/gemini-desktop.json';
  function desktopFeed(now) {
    if(testing || demo || !node || (logs.length && !peers)) return null;
    if(!$.NSFileManager.defaultManager.fileExistsAtPath(desktopFile)) {
      desktopEnabled=false;desktopCheck=0;geminiSince=0;
      return null;
    }
    if(now>=desktopCheck || now<desktopCheck-12000) {
      try {desktopEnabled=helper(['doctor','--source','gemini-app'])[0].active===true;}
      catch {desktopEnabled=false;}
      desktopCheck=now+12000;
    }
    const info=BellDesktop.probe(desktopEnabled);
    if(!info.pid) {geminiSince=0;return null;}
    if(!geminiSince) geminiSince=now;
    return {id:'gemini-app:live',source:'gemini-app',name:t('正在生成 · 应用级'),
      events:[{kind:'BackgroundWork',ts:now}],pid:info.pid};
  }
  // A nested poll while waiting for a helper could swallow a new reminder.
  let refreshing=false;
  function refresh() {
    if(refreshing) return;
    refreshing=true;
    try {refreshView();} finally {refreshing=false;}
  }
  function refreshView() {
    const now = demo ? BellMenu.demoTime : Date.now();
    let feed,signals,rollouts;
    try {
      if (demo) {
        feed=BellMenu.example(step,t);
        for(const s of feed.sessions) if(demoResolved.has(s.id))
          s.events.push({kind:'PostToolUse',ts:now,tool:'build'});
      }
      else if (logs.length) {
        feed=recent ? logs[0]() : BellMenu.combineLogs(logs.map(reader=>{
          try { return reader(); }
          catch { return {sessions:[],note:'无法读取'}; }
        }));
        if(peers) {
          try { signals=read(); }
          catch { signals={sessions:[],note:'其他助手的信号读取失败'}; }
          rollouts=new Set(feed.sessions.map(r=>r.id));
          feed=BellMenu.withPeers(feed,signals,recent);
        }
      } else signals=feed=read();
    }
    catch {
      feed = {sessions:[],note:'读取失败 · 请检查信号文件权限与格式'};
      inbox = new AgentBell.Inbox();
    }
    if(!demo && (now-lastPruned>=60000 || now<lastPruned)) saveMarks(now);
    const desktop=desktopFeed(now);
    if(desktop) feed={...feed,sessions:feed.sessions.concat(desktop)};
    const list=demo?demoList:localList;
    const reminderTime=Date.now();
    current = BellMenu.snapshot(feed,now,inbox,reminderTime,{
      list,translate:t,selected:!!logs.length && !recent,prefs:sheet.prefs,detail:sheet.detail
    });
    const visible=current.inspected?current.all.concat(current.inspected):current.all;
    current.step=step;
    current.readOnly=!!logs.length;
    current.recent=recent;
    current.canDiscover=!!node && !demo && !recent;
    if(current.readOnly && sheet.prefs.titles) {
      if(logIds.size && !readTitles) {
        const ids=new Set(logIds.values());
        readTitles=createReader(codexHome+'/session_index.jsonl','',false,text=>BellMenu.threadTitles(text,ids));
      }
      let titles=new Map();
      try { if(readTitles) titles=readTitles(); } catch { /* Optional metadata. Keep progress available. */ }
      BellMenu.nameLogs(visible.filter(r=>r.source==='codex'),logIds,titles,logAliases);
    } else readTitles=null;
    if(!demo && (signals || logKeys.size)) {
      const rows=!signals?[]:visible.filter(r=>r.source!=='gemini-app' && !rollouts?.has(r.id));
      const titles=sheet.prefs.titles && rows.length>0;
      const logRows=visible.filter(r=>logKeys.has(r.id) && (!rollouts || rollouts.has(r.id)));
      const keys=logRows.map(r=>logKeys.get(r.id)).sort();
      const scope=JSON.stringify([titles,keys]);
      if(node && (scope!==routeScope || signals!==routesFor || now-lastSweep>=(titles || keys.length?12000:60000) || now<lastSweep)) {
        try {routes=helper(['targets','--bind',...(titles?['--titles']:[]),...keys]);}
        catch {routes={};warning='定位信息不可用，请检查接入与诊断';}
        routesFor=signals;routeScope=scope;lastSweep=now;
      }
      BellMenu.nameHooks(rows,routes,peers?logAliases:aliases,titles,seenTitles,t);
      for(const row of logRows) BellMenu.bindRoute(row,routes,logKeys.get(row.id));
      if(!testing) for(const row of rows) BellDesktop.attach(row,routes[row.id]?.app);
    }
    // Only generated placeholders change language. Never infer a title's origin
    // from its text, which may coincide with any UI label.
    const logLabel=id=>id.replace(/^日志 /,'Log ').replace(/^当前会话$/,'Current session');
    if(current.readOnly && BellNative.english) for(const row of visible) {
      if(row.source!=='codex') continue;
      if(row.short) {
        if(!recent && row.short===row.id) row.short=logLabel(row.short);
        continue;
      }
      if(recent && rollouts?.has(row.id)) row.name=t('会话')+' · '+row.id.slice(6,14);
      else if(!recent && row.name===row.id) row.name=logLabel(row.id);
    }
    if(desktop) {
      const row=visible.find(r=>r.id===desktop.id);
      if(row) {
        row.ts=geminiSince;
        row.reason='检测到生成控件，仅能切回 Gemini 应用。';
        BellDesktop.attach(row,'gemini-app');
      }
    }
    const expanded=hasIsland() && sheet.update(current,islandMode && (alerts||demo),Date.now());
    if(expanded) {
      if(testing && !demo) islandNotices++;
      scheduleIsland();
    }
    // Capture the channel at the time of this poll. Changing the preference
    // later must not rewrite how an outstanding prompt was handled.
    const mode=demo?'demo':current.readOnly?'readOnly':'live';
    const shouldReport=mode==='live' && current.added.length;
    function describeNotices(outcome) {
      if(shouldReport) for(const id of current.added) inbox.record(id,outcome);
      for(const row of visible) row.notice=inbox.explain(row,reminderTime,mode);
    }
    const islandOutcome=!alerts?'islandOff':expanded?'island':sheet.settings?'settings':'viewing';
    const systemOutcome=()=>shouldReport && alerts?notify():'systemOff';
    describeNotices(islandMode?islandOutcome:systemOutcome());
    if(hasIsland()) {
      const wasIsland=islandMode;
      paintIsland();
      // The native panel can fail and fall back to the system menu.
      if(wasIsland && !islandMode) describeNotices(systemOutcome());
    }
    draw(current,now);
  }
  function showRecent() {
    if(!node || demo || recent) return;
    switchSource(false,[],true);
    showIsland(null,true);
  }
  function switchSource(useDemo, paths = [],useRecent=false) {
    hideIsland();
    lastClosed=0;
    viewing=false;
    demoList=new AgentBell.SessionList();
    sheet.prefs=useDemo ? BellIsland.preferences({island:islandMode}) : livePrefs;
    islandMode=sheet.prefs.island && !menuLaunch;
    demoResolved.clear();
    demo = useDemo;
    BellNative.use(liveLanguage);
    recent=peers=useRecent;
    recentReaders.clear();
    hiddenLogs.clear();
    scanAt=0;
    routesFor=null;
    routeScope='';
    routes={};
    seenTitles.clear();
    following=!!currentPath && paths.length===1 && paths[0]===currentPath;
    readTitles=null;
    logIds.clear();
    logKeys.clear();
    logAliases.clear();
    logs = recent ? [readRecent] : paths.map((file,i)=>{
      const filename = file.split('/').pop();
      const suffix = filename.match(/^rollout-.*([0-9a-f]{8})\.jsonl$/i);
      const follow=file===currentPath;
      const name=follow?'当前会话':'日志 '+(i+1);
      const key=name+(suffix?' · '+suffix[1]:'');
      const id=BellMenu.logThread(file,codexHome);
      if(id) rememberLog(key,id,file);
      return createReader(file,key,follow);
    });
    step = 0;
    alerts = !testing && !demo && !logs.length && sheet.prefs.alerts;
    warning = '';
    inbox = new AgentBell.Inbox();
    refresh();
    if(demo) showIsland('todo');
    else if(logs.length && hasIsland() && !following && !recent) showIsland('all');
  }
  function choose() {
    const panel = $.NSOpenPanel.openPanel;
    panel.canChooseDirectories = false;
    panel.canChooseFiles = true;
    panel.allowsMultipleSelection = true;
    panel.allowedFileTypes = ['jsonl'];
    panel.showsHiddenFiles = true;
    panel.message = t('选择 1 至 8 份 Codex 会话日志。只在本地查看进度，不会发起授权。');
    panel.prompt = t('查看进度');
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
    if (!step) {
      inbox = new AgentBell.Inbox();
      demoList=new AgentBell.SessionList();
      demoResolved.clear();
    }
    sheet.detail='';
    refresh();
    if(!step || step===1) showIsland('todo');
  }
  function quit() {
    // stop() takes effect after AppKit receives the next event. Wake the run
    // loop even if the user does not move the mouse after choosing Quit.
    hideIsland();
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
          actionsMenu.performActionForItemAtIndex(actionsMenu.indexOfItemWithTitle(t('退出 AgentBell')));
        } else {refresh();checkFinder();}
      }),
      'mouseEntered:':method(function(){hoverIsland(true);}),
      'mouseExited:':method(function(){hoverIsland(false);}),
      'islandTick:':method(function(){
        islandTimer=null;
        if(!hasIsland()) return;
        sheet.tick(Date.now());
        paintIsland();
        scheduleIsland();
      }),
      'islandAction:':method(actOnIsland),
      'statusClick:':method(statusClick),
      'ringTick:':method(()=>island?.ringTick()),
      'settings:':method(openSettings),
      'islandMode:':method(function(){setPlacement(!islandMode);}),
      'snooze:':method(function(sender){mute(sender,true);}),
      'dismiss:':method(function(sender){mute(sender,false);}),
      'refresh:':method(function(){scanAt=0;refresh();}),
      'toggleAlerts:':method(function(){
        refresh(); applySetting('alerts');
      }),
      'advance:':method(advance), 'choose:':method(function(){
        try { choose(); }
        catch { warning='无法打开日志，已保留当前来源'; refresh(); }
      }),
      'recent:':method(showRecent),
      'current:':method(function(){
        if(currentPath) {switchSource(false,[currentPath]);showIsland('all',true);}
      }),
      'peers:':method(function(){
        if(!logs.length || demo || recent) return;
        peers=!peers;
        routesFor=null;
        routes={};
        seenTitles.clear();
        refresh();
        if(hasIsland()) showIsland('all');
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
  item.button.target=target;
  item.button.action='statusClick:';
  function selfTest() {
    const assert = (ok,desc) => { if (!ok) throw Error('AgentBell: '+desc); };
    const click = title => {
      const i = Number(actionsMenu.indexOfItemWithTitle(title));
      assert(i>=0,'missing menu action '+title);
      actionsMenu.performActionForItemAtIndex(i);
    };
    const lines = [];
    function signal(kind,pad='') {
      lines.push(JSON.stringify({agentbell:2,source:'claude',kind,session:'012345abcdef',label:'测试',ts:Date.now()}));
      const text = pad + lines.join('\n')+'\n';
      assert($(text).writeToFileAtomicallyEncodingError(scratch,true,$.NSUTF8StringEncoding,null),'write temporary fixture');
    }
    assert(typeof systemLanguage==='string','macOS preferred language');
    assert(current.note.includes('等待接入'),'missing feed');
    const sample={source:'codex',id:'codex:0123456789ab',name:'sample'};
    const at=Date.now();
    const sampleFeed=BellMenu.withPeers(
      {sessions:[{...sample,events:[{kind:'task_started',ts:at-1000,turn:'sample-turn'}]}]},
      {sessions:[{...sample,events:[{kind:'Stop',ts:at,turn:'78fdfc034299'}]}]},true);
    assert(BellMenu.snapshot(sampleFeed,at,new AgentBell.Inbox()).counts.done===1,'native turn key and newer hook');
    if(node) {
      const probe=helper(['doctor']);
      assert(probe.length===Object.keys(AgentBell.providers).length-1 && probe.every(p=>!p.active && !p.error),'native diagnostic bridge');
      const picker=hostPicker(probe);
      assert(Number(picker.numberOfItems)===probe.length && probe.some(h=>h.source==='pi') && probe.some(h=>h.source==='trae-cn') && probe.some(h=>h.source==='gemini-app'),'all hosts listed');
      picker.selectItemAtIndex(3);
      assert(ObjC.unwrap(picker.titleOfSelectedItem)==='Antigravity','host selection');
    }
    const find=(action,id)=>[...island.buttons.values()].find(b=>
      b.action===action && (!id || b.row?.id===id))?.button;
    const press=(action,id)=>{
      const b=find(action,id);
      assert(b,'missing panel action '+action);
      b.performClick(null);
    };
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
        assert(expected ? sheet.open && find('visit') : !sheet.open,'panel transition '+kind);
        return elapsed;
      }
      const shown=measure('PermissionPrompt','1'), cleared=measure('PostToolUse','');
      assert(islandNotices===1 && simulatedAlerts===0 && !sheet.open && find('expand'),'one panel alert retracted');
      return 'PASS synthetic input · native 3 s timer · visible '+shown+' ms · retracted '+cleared+' ms';
    }
    const screen=$.NSScreen.screens.objectAtIndex(0);
    const top=screen.frame.origin.y+screen.frame.size.height;
    const atTop=()=>Math.abs(island.panel.frame.origin.y+island.panel.frame.size.height-top)<1;
    assert(atTop() && !sheet.open && find('expand') && !find('settings'),'compact at physical screen edge');
    assert(ObjC.unwrap(find('expand').toolTip)==='0 running · 点击展开','empty running count');
    for(const name of ['agentbell','left','right',...Object.keys(AgentBell.providers)])
      assert(iconFor(name,20)?.isValid,'bundled icon '+name);
    for(const size of [18,20,24]) for(const name of ['agentbell','left','right']) {
      const marked=iconFor(name,size,true);
      assert(marked!==iconFor(name,size) && marked.isValid && marked.size.width===size &&
        marked.size.height===size && marked===iconFor(name,size,true),'separate fixed-size waiting artwork');
    }
    click('设置…');
    assert(atTop() && sheet.settings && find('return') && find('view-menu'),'settings from menu');
    press('language-en');
    assert(sheet.settings && ObjC.unwrap(find('setup').title)==='Connections  ›' &&
      Number(actionsMenu.indexOfItemWithTitle('Quit AgentBell'))>=0 &&
      ObjC.unwrap(item.button.toolTip).includes('Local hooks'),'English panel, menu and tooltip');
    press('language-zh');
    assert(ObjC.unwrap(find('setup').title)==='接入与诊断  ›','switch back without restarting');
    assert(version.state==='same' && find('checkVersion'),'launcher bytes match disk');
    const firstCheck=version;
    refresh();
    assert(version===firstCheck,'no version check on session refresh');
    scripts.reverse();
    press('checkVersion');
    assert(version.state==='changed' && sheet.settings,'manual check detects a different script order');
    scripts.reverse();
    scripts.push('agentbell-missing-test.js');
    press('checkVersion');
    assert(version.state==='unknown' && sheet.settings,'unavailable source never matches');
    scripts.pop();
    revealFromFinder('settings');
    assert(version.state==='same' && sheet.settings,'Finder rechecks without leaving settings');
    press('titles');
    assert(!sheet.prefs.titles,'hook title privacy');
    press('titles');
    press('hover');
    press('delay-15');
    item.visible=false;
    assert(!item.visible,'simulate hidden status item');
    press('view-menu');
    assert(item.visible,'menu-only mode reveals a hidden status item');
    press('checkVersion');
    assert(version.state==='same' && find('setup'),'menu version check preserves setup');
    assert(!sheet.prefs.hover && sheet.prefs.delay===15 && !islandMode && sheet.settings,'live settings');
    assert(!alerts && !find('hover') && find('alerts'),'switching to the menu keeps notifications off');
    press('return');
    assert(!island.panel.visible,'system mode closes island');
    const badgeText=()=>ObjC.unwrap(item.button.title).trim();
    assert(badgeText()==='0' && item.button.image.isValid,'idle menu bar cat and zero');
    const pressCat=()=>item.button.performClick(null);
    assert(!ObjC.unwrap(item.menu),'status item does not intercept the click');
    pressCat();
    assert(sheet.open && sheet.tab==='active' && find('more') && find('setup'),'cat opens active and keeps setup');
    assert(island.panel.visible && !atTop() && !island.panel.keyWindow,'panel below menu without taking focus');
    pressCat();
    assert(!sheet.open && !island.panel.visible,'second click closes without a notch strip');
    revealFromFinder('first');
    assert(sheet.open && island.panel.visible,'Finder shows menu panel');
    sheet.expand('all',Date.now());
    revealFromFinder('again');
    assert(sheet.open && sheet.tab==='all' && !islandMode,'Finder preserves an open list');
    pressCat();
    revealFromFinder('again');
    assert(!sheet.open,'do not replay the same Finder request');
    click('设置…');
    press('alerts');
    assert(alerts && !islandMode,'enable system alerts without changing placement');
    press('alerts');
    press('view-island');
    press('hover');
    press('delay-7');
    press('collapse');
    assert(atTop() && !alerts && sheet.prefs.hover && islandMode && !sheet.open,'settings restored');
    click('试用模拟会话');
    press('settings');
    press('language-en');
    assert(liveLanguage==='zh' && current.all.some(r=>r.name.startsWith('Refactor payments')),'isolated English demo');
    press('language-zh');
    assert(version.state==='same' && find('checkVersion'),'demo can check local desktop code');
    press('delay-3');
    press('idle-5');
    press('keep-30');
    press('limit-3');
    assert(sheet.prefs.idle===5 && sheet.prefs.keep===30 && sheet.prefs.limit===3 && livePrefs.limit===5,'list settings');
    press('idle-15');
    press('keep-120');
    press('limit-5');
    assert(livePrefs.delay===7 && !find('setup'),'demo settings stay isolated');
    press('return');
    assert(current.title==='3' && current.rows.length===6 && !current.counts.interrupted,'archived sessions excluded');
    assert(island.panel.visible && !island.panel.keyWindow,'nonactivating demo panel');
    press('all');
    assert(sheet.tab==='all' && !find('visit','6') && find('next'),'interrupted session archived, paging preserved');
    press('next');
    assert(find('visit','5') && find('prev'),'sixth visible session');
    press('prev');
    press('todo');
    press('progress','0');
    assert(sheet.detail==='0' && sheet.layout(current,true,BellMenu.demoTime,760).rows[0].notice.includes('模拟'),
      'pending card opens the explanation without a jump');
    press('back');
    press('visit','0');
    assert(sheet.detail==='0','demo focus stays in preview');
    press('finish');
    assert(!sheet.open && current.counts.wait===0,'auto collapse on last resolution');
    press('expand');
    assert(sheet.tab==='active' && find('visit','3') && find('file','4'),'expand shows unread results');
    press('visit','4');
    assert(sheet.detail==='4' && current.inspected && !current.counts.done,'opened result leaves lists and counts');
    press('back');
    assert(!find('visit','4'),'read result stays hidden');
    press('advance');
    assert(current.counts.wait===1 && sheet.open,'demo new prompt');
    press('snooze','check');
    assert(!sheet.open && current.all.find(r=>r.id==='check').muted,'snoozed');
    press('expand');
    assert(!find('restore','check'),'snooze hides the task from active');
    press('all');
    press('progress','check');
    assert(current.all.find(r=>r.id==='check').notice.includes('稍后提醒'),'snoozed reason remains accessible');
    press('back');
    press('restore','check');
    press('todo');
    press('dismiss','check');
    assert(!sheet.open && current.counts.wait===1,'dismiss only hides');
    press('expand');
    press('advance');
    press('advance');
    press('advance');
    assert(step===0 && current.title==='3','reset demo');
    press('collapse');
    assert(!sheet.open,'manual collapse');
    target.mouseEntered(null);
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(.35));
    assert(sheet.open && sheet.tab==='active' && find('visit','0'),'hover opens active without a click');
    press('todo');
    assert(find('snooze'),'pending actions after hover');
    target.mouseExited(null);
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(.85));
    assert(!sheet.open && find('expand'),'pointer exit collapses');
    click('模拟新授权请求');
    assert(current.title==='4','new request');
    click('模拟工具返回');
    assert(current.title==='3','tool result');
    click('模拟任务结束');
    assert(current.counts.done===2,'task ended');
    click('仅用菜单栏');
    click('重置演示');
    assert(!sheet.open && !island.panel.visible && badgeText()==='演示 1' && livePrefs.island,'isolated menu demo');
    pressCat();
    assert(sheet.tab==='active' && current.active.length===5 && !find('next') && !find('visit','6'),'five active sessions in menu');
    press('all');
    assert(sheet.tab==='all' && find('next') && !find('visit','6'),'all excludes archived in menu-only mode');
    press('next');
    press('visit','5');
    assert(sheet.detail==='5' && find('back'),'menu details on second page');
    press('back');
    assert(sheet.page===1 && find('visit','5'),'return to same page');
    press('settings');
    press('return');
    assert(sheet.page===1 && find('visit','5'),'settings preserve current page');
    press('todo');
    assert(find('snooze','0'),'pending actions shared with island');
    press('all');
    press('settings');
    press('return');
    assert(sheet.tab==='all' && find('next') && !islandMode,'settings back to all');
    press('file','1');
    assert(!current.counts.verify && current.title==='2' && !find('visit','1'),'archive one uncertain request');
    press('collapse');
    assert(!island.panel.visible,'menu-only leaves notch clear');
    signal('PermissionPrompt');
    click('返回本地信号');
    assert(current.title==='1' && !current.added.length,'no replay on attach');
    assert(current.waiting===1 && item.button.image.isEqual(iconFor('agentbell',20,true)),'silent first prompt marks cat');
    assert(current.rows[0].notice.includes('首次读取'),'first read explains suppressed alert');
    click('开启桌面提醒');
    signal('PostToolUse');
    click('立即刷新');
    assert(current.counts.busy===1 && simulatedAlerts===0,'resolved');
    assert(current.rows[0].notice.includes('对应的结果'),'only a matched result explains resolution');
    signal('PermissionPrompt');
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(.45));
    assert(ticks>0 && islandNotices===1 && simulatedAlerts===0 && current.title==='1','poll and deduplicate');
    assert(ObjC.unwrap(item.button.title).trim()==='1','actual status button count');
    const sub=actionsMenu.itemAtIndex(3).submenu.itemAtIndex(0).submenu;
    assert(sub.numberOfItems>=3,'session details');
    assert(current.rows[0].notice.includes('已展开灵动岛') &&
      Number(sub.indexOfItemWithTitle('提醒 · '+current.rows[0].notice))>=0,'island and menu share the alert explanation');
    sub.performActionForItemAtIndex(sub.indexOfItemWithTitle('本次忽略'));
    assert(current.title==='' && current.rows[0].state==='wait','dismiss without approving');
    assert(!current.waiting && item.button.image.isEqual(iconFor('agentbell',20)),'dismiss clears cat dot');
    signal('Stop','中'.repeat(720000)+'\n');
    click('立即刷新');
    assert(current.counts.done===1 && current.note.includes('2 MiB'),'read bounded tail');
    click('仅用菜单栏');
    assert(!island.panel.visible && badgeText()==='0','hide island');
    pressCat();
    assert(sheet.tab==='active' && find('visit') && !find('setup'),'unread result on active');
    press('all');
    press('file');
    assert(!current.all.length && !find('setup') && current.hasSignals,'archived without a false setup prompt');
    press('active');
    assert(!find('visit') && !current.active.length,'no archived items in active');
    pressCat();
    const idleWidth=item.button.bounds.size.width;
    signal('UserPromptSubmit');
    click('立即刷新');
    assert(current.all.length===1 && badgeText()==='1' && ObjC.unwrap(item.button.toolTip).includes('执行中 1'),'new work reappears');
    assert(item.button.bounds.size.width===idleWidth,'single-digit counts keep a stable width');
    pressCat();
    signal('PermissionPrompt');
    click('立即刷新');
    click('立即刷新');
    assert(simulatedAlerts===1 && islandNotices===1,'one system banner only');
    press('progress');
    assert(sheet.detail && current.rows[0].notice.includes('已请求系统通知') && simulatedAlerts===1,
      'showing a delivery attempt does not resend the banner');
    press('back');
    assert(badgeText()==='0' && current.title==='1' && sheet.tab==='active' && !sheet.automatic,'banner leaves open list alone');
    assert(item.button.bounds.size.width===idleWidth && item.button.image.isEqual(iconFor('agentbell',20,true)) &&
      ObjC.unwrap(item.button.toolTip).includes('等你回应 1'),'waiting dot preserves zero and menu width');
    pressCat();
    assert(!island.panel.visible,'no duplicate island');
    click('显示灵动岛');
    assert(island.panel.visible && !sheet.open,'mode switch does not replay');
    assert(ObjC.unwrap(find('expand').toolTip).includes('0 running · 等你回应 1'),'collapsed island announces prompt');
    assert(current.rows[0].notice.includes('已请求系统通知'),'switching modes preserves the original channel');
    press('expand');
    press('todo');
    const old=find('dismiss');
    signal('PostToolUse');
    signal('UserPromptSubmit');
    signal('PermissionPrompt');
    old.performClick(null);
    assert(current.title==='1' && !current.rows[0].muted,'stale click rejected');
    click('关闭桌面提醒');
    assert(!alerts,'toggle off');
    const log = JSON.stringify({type:'event_msg',timestamp:new Date().toISOString(),payload:{type:'task_started'}});
    assert($(log).writeToFileAtomicallyEncodingError(scratch,true,$.NSUTF8StringEncoding,null),'write temporary rollout');
    click('选择 Codex 日志…');
    assert(island.panel.visible && sheet.open && sheet.tab==='all' && find('visit'),'log import shows progress');
    assert(current.readOnly && current.rows[0].source==='codex' && !find('snooze'),'read-only Codex log');
    assert(current.rows[0].notice.includes('返回本地信号'),'read-only alert instructions');
    assert(current.counts.busy===1 && current.rows[0].name==='日志 1','rollout selection');
    assert(Number(actionsMenu.indexOfItemWithTitle('开启桌面提醒'))===-1,'progress-only mode');
    click('同时显示其他助手（只读）');
    assert(peers && current.readOnly && !alerts && sheet.tab==='all','combined read-only mode');
    click('仅看所选 Codex 会话');
    assert(!peers && current.all.length===1,'restore selected logs');
    press('collapse');
    assert(ObjC.unwrap(find('expand').toolTip)==='1 running · 点击展开','one running log');
    press('expand');
    press('settings');
    assert(sheet.settings && find('finishAlert') && !find('alerts'),'expanded gear and read-only settings');
    logAliases.set('日志 1','示例任务');
    refresh();
    assert(current.rows[0].name==='示例任务' && find('titles'),'log alias and title preference');
    press('language-en');
    assert(current.rows[0].name==='示例任务' && current.rows[0].id==='日志 1' &&
      current.rows[0].short==='Log 1','English metadata preserves the alias and internal ID');
    press('language-zh');
    press('titles');
    assert(!sheet.prefs.titles && !readTitles && current.rows[0].name==='日志 1','hide titles');
    press('titles');
    assert(current.rows[0].name==='示例任务','restore visible alias');
    logAliases.clear();
    press('finishAlert');
    press('return');
    assert(sheet.prefs.finish && sheet.tab==='all' && atTop(),'return to live session');
    click('仅用菜单栏');
    assert(!island.panel.visible && badgeText()==='1' && !alerts,'hide without system banners');
    click('选择 Codex 日志…');
    assert(!island.panel.visible && !islandMode && badgeText()==='1','new logs retain menu-only placement');
    pressCat();
    press('visit','日志 1');
    assert(sheet.layout(current,false,Date.now(),760).timeline.length && !find('dismiss'),'read-only card from menu bar');
    press('back');
    pressCat();
    click('设置…');
    assert(find('view-island') && !find('finishAlert') && !find('alerts'),'read-only menu settings');
    press('return');
    assert(!island.panel.visible,'menu settings close without an idle island');
    click('显示灵动岛');
    assert(island.panel.visible && find('expand'),'show again');
    const follow=createReader(scratch,'当前会话',true);
    const appendChunk=chunk=>{
      const handle=$.NSFileHandle.fileHandleForWritingAtPath(scratch);
      try { handle.seekToEndOfFile;handle.writeData($(chunk).dataUsingEncoding($.NSUTF8StringEncoding)); }
      finally { handle.closeFile; }
    };
    const liveState=()=>BellMenu.snapshot(follow(),Date.now(),new AgentBell.Inbox()).all[0]?.state;
    const done=log.replace('task_started','task_complete');
    appendChunk('\n'+JSON.stringify({type:'response_item',text:'中'.repeat(720000)})+'\n'+done.slice(0,18));
    assert(liveState()==='busy','large progress log with partial final line');
    appendChunk(done.slice(18)+'\n');
    assert(liveState()==='done','appended completion');
    appendChunk(log+'\n');
    assert(liveState()==='busy','next turn');
    appendChunk(log.replace('task_started','turn_aborted')+'\n');
    assert(liveState()==='interrupted','appended abort');
    click('立即刷新');
    assert(current.counts.interrupted===1 && !current.title && !sheet.open,'interrupted without completion card');
    press('expand');
    press('visit','日志 1');
    const detail=sheet.layout(current,false,Date.now(),760);
    assert(detail.timeline.at(-1).name==='本轮中断' && find('back'),'read-only progress timeline');
    press('back');
    if(node) {
      click('仅用菜单栏');
      signal('UserPromptSubmit');
      pressCat();
      press('recent');
      assert(recent && !alerts && current.readOnly && current.all.length===1 && current.all[0].source==='claude',
        'recent scope keeps hooks when the isolated Codex home is empty');
      assert(sheet.tab==='active' && find('visit') && !find('snooze') && !find('recent'),'read-only recent actions');
      pressCat();
      assert(!island.panel.visible,'close recent panel');
      const dir=codexHome+'/sessions/2026/01/01';
      const id='12345678-1234-4567-8901-123456789abc';
      const file=dir+'/rollout-2026-01-01T00-00-00-'+id+'.jsonl';
      const head=JSON.stringify({type:'session_meta',payload:{id,source:'vscode',originator:'Codex Desktop'}});
      assert($.NSFileManager.defaultManager.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(dir,true,$({}),null),'temporary sessions');
      assert($(head+'\n'+log+'\n').writeToFileAtomicallyEncodingError(file,true,$.NSUTF8StringEncoding,null),'synthetic desktop metadata');
      const childId=id.replace(/c$/,'d'),childFile=file.replace(id,childId);
      const childHead=JSON.stringify({type:'session_meta',payload:{id:childId,source:{subagent:{other:'guardian'}},parent_thread_id:id}});
      assert($(childHead+'\n'+log+'\n').writeToFileAtomicallyEncodingError(childFile,true,$.NSUTF8StringEncoding,null),'synthetic child');
      const childReader=createReader(childFile,'child',true);
      assert(!childReader().sessions.length,'no selected child');
      const childHandle=$.NSFileHandle.fileHandleForWritingAtPath(childFile);
      try {childHandle.seekToEndOfFile;childHandle.writeData($(done+'\n').dataUsingEncoding($.NSUTF8StringEncoding));}
      finally {childHandle.closeFile;}
      assert(!childReader().sessions.length,'child remains hidden after an append');
      const big=childHead+'\n'+'x'.repeat(2*1024*1024)+'\n'+log+'\n';
      assert($(big).writeToFileAtomicallyEncodingError(childFile,true,$.NSUTF8StringEncoding,null),'large child');
      assert(!createReader(childFile,'child')().sessions.length,'selected child header outside tail');
      click('立即刷新');
      pressCat();
      const key='codex:'+turnKey(id);
      assert(!current.all.some(r=>r.id==='codex:'+turnKey(childId)),'no child in recent list');
      assert(find('progress',key) && ObjC.unwrap(find('visit',key).title).includes('回到会话'),'direct return in recent menu');
      press('progress',key);
      assert(sheet.detail===key && find('visit',key) && find('back'),'timeline keeps its return action');
      press('back');
      press('visit',key);
      assert(!sheet.open && !island.panel.visible,'return collapses menu without opening a real window in self-test');
      click('显示灵动岛');
      switchSource(false,[file]);
      assert(find('visit') && find('progress') && !find('snooze'),'selected log has separate actions on island');
      press('progress');
      assert(sheet.detail && find('back') && find('visit'),'island timeline navigation');
      press('back');
      press('visit');
      assert(!sheet.open,'return collapses island');
    }
    testQuit = true;
    app.run;
    assert(didQuit,'actual run loop and Quit');
    return 'PASS AgentBell macOS · status button, shared cards, paging, recent scope, screen edge, bilingual settings, desktop version, stale clicks, mode switching, timer, menus, bounded UTF-8, rollout, titles, Quit';
  }
  try {
    revealMenuOnly();
    if(argv[1]==='--recent') switchSource(false,[],true);
    else if(currentPath) switchSource(false,[currentPath]);
    else refresh();
    timer = $.NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(
      testing && !timing ? 0.1 : 3,target,'tick:',null,true);
    if (testing) return selfTest();
    checkFinder();
    if(demo) showIsland('todo');
    if(!demo && !logs.length) onboarding(true);
    app.run;
  } finally {
    if (timer) timer.invalidate;
    hideIsland();
    bar.removeStatusItem(item);
    if (testing) {
      $.NSFileManager.defaultManager.removeItemAtPathError(scratch,null);
      $.NSFileManager.defaultManager.removeItemAtPathError(codexHome,null);
    }
  }
}
