// One nonactivating AppKit panel. No web view, global event taps or screen capture.
function createIslandPanel(target,iconFor,statusButton) {
  const tr=BellNative.t;
  const panel=$.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer(
    $.NSMakeRect(0,0,140,28),$.NSWindowStyleMaskNonactivatingPanel,$.NSBackingStoreBuffered,false);
  panel.opaque=false;
  panel.backgroundColor=$.NSColor.clearColor;
  panel.hasShadow=false;
  panel.hidesOnDeactivate=false;
  panel.becomesKeyOnlyIfNeeded=true;
  // Sit directly against the screen edge, including the two strips beside the camera.
  panel.level=Number($.NSStatusWindowLevel)+1;
  panel.movable=false;
  panel.collectionBehavior=$.NSWindowCollectionBehaviorCanJoinAllSpaces |
    $.NSWindowCollectionBehaviorFullScreenAuxiliary | $.NSWindowCollectionBehaviorIgnoresCycle;
  panel.excludedFromWindowsMenu=true;
  const tracking=$.NSTrackingArea.alloc.initWithRectOptionsOwnerUserInfo(
    $.NSMakeRect(0,0,0,0),$.NSTrackingMouseEnteredAndExited | $.NSTrackingActiveAlways |
    $.NSTrackingInVisibleRect,target,null);
  panel.contentView.addTrackingArea(tracking);
  const color=hex=>$.NSColor.colorWithSRGBRedGreenBlueAlpha(
    (hex>>16)/255,((hex>>8)&255)/255,(hex&255)/255,1);
  const white=0xf6f6f9,gray=0xaaabb7,amber=0xffc567,dark=0x000000,fill=0x262629;
  const tones={
    claude:[0x4a2a21,0xff9366],codex:[0x233553,0xb0cbff],
    gemini:[0x392859,0xcbaaff],antigravity:[0x164639,0x84e6c9],
    pi:[0xf0edf8,0x252135],trae:[0x13382b,0x64eba2],generic:[0x29304b,0xc7d2ff]
  };
  const status={wait:amber,verify:0xe4ab70,busy:0x6ae0b9,failed:0xd3a2ff,interrupted:0x74d5f1,done:gray,unknown:gray};
  const buttons=new Map();
  // Use the 64-bit AppKit alignment values consistently across JXA versions.
  const center=1,right=2;
  let generation=0,stamp='',canvas,height,cap,offset=0;
  // Coordinates within the panel are expressed from the top left.
  function rect(x,y,w,h) { return $.NSMakeRect(x,height-offset-y-h,w,h); }
  function box(x,y,w,h,r,bg) {
    const b=$.NSBox.alloc.initWithFrame(rect(x,y,w,h));
    b.boxType=$.NSBoxCustom;
    b.borderType=$.NSNoBorder;
    b.fillColor=color(bg);
    b.cornerRadius=r;
    b.borderWidth=0;
    canvas.addSubview(b);
    return b;
  }
  function picture(name,x,y,size,waiting=false) {
    const image=iconFor(name,size,waiting);
    if(!image) return null;
    const view=$.NSImageView.imageViewWithImage(image);
    view.frame=rect(x,y,size,size);
    canvas.addSubview(view);
    return view;
  }

  // Only the paw and bell change pose. No idle timer or perpetual animation.
  const poses=['left','right','left','right','agentbell'];
  let cat,catSize,catWaiting,ringTimer,pose=0;
  function stopRing() {
    if(ringTimer) { ringTimer.invalidate; ringTimer=null; }
    if(cat) cat.image=iconFor('agentbell',catSize,catWaiting);
    pose=0;
  }
  function ringTick() {
    const image=iconFor(poses[pose++],catSize,catWaiting);
    if(!image || !cat || pose>=poses.length) {stopRing();return;}
    cat.image=image;
  }
  function glyph(symbol,x,y,w,h,tint,description='') {
    const img=$.NSImage.imageWithSystemSymbolNameAccessibilityDescription(symbol,tr(description));
    const icon=$.NSImageView.imageViewWithImage(img);
    icon.frame=rect(x,y,w,h);
    icon.contentTintColor=color(tint);
    canvas.addSubview(icon);
  }
  function label(text,x,y,w,size,fg=white,weight=0,align=0,literal=false) {
    const t=$.NSTextField.labelWithString(literal?text:tr(text));
    t.font=$.NSFont.systemFontOfSizeWeight(size,weight);
    t.textColor=color(fg);
    t.alignment=align;
    t.lineBreakMode=$.NSLineBreakByTruncatingTail;
    t.frame=rect(x,y,w,size+7);
    canvas.addSubview(t);
    return t;
  }
  function button(action,text,x,y,w,h,row,bg=fill,fg=white,size=13,description=text) {
    if(bg!==null) box(x,y,w,h,Math.min(11,h/2),bg);
    description=tr(description);
    const b=$.NSButton.buttonWithTitleTargetAction(tr(text),target,'islandAction:');
    b.frame=rect(x,y,w,h);
    b.bordered=false;
    if(action==='collapse') {
      b.image=$.NSImage.imageWithSystemSymbolNameAccessibilityDescription('chevron.up',tr('收起'));
      b.imagePosition=$.NSImageOnly;
    }
    b.font=$.NSFont.systemFontOfSizeWeight(size,0.23);
    b.contentTintColor=color(fg);
    b.tag=++generation;
    b.accessibilityLabel=(row?row.name+' · ':'')+(action==='collapse'?tr('收起'):description);
    if(description && !text) b.toolTip=description;
    buttons.set(generation,{action,row,button:b});
    canvas.addSubview(b);
    return b;
  }
  function line(y) { box(20,y,452,1,0,0x2c2c30); }
  function drawRow(r,y,v) {
    const provider=AgentBell.providers[r.source];
    const [bg,fg]=tones[r.source]||tones[provider.icon]||tones.generic;
    const slim=v.tab!=='todo'&&!v.detail;
    const size=slim?36:42;
    const top=y+(slim?12:16);
    const pad=r.source==='codex'?0:5;
    if(pad) box(20,top,size,size,11,r.source==='antigravity'?0xf2f5ff:bg);
    if(!picture(r.source,20+pad,top+pad,size-2*pad))
      label(provider.mark,20,top+(slim?4:6),size,slim?21:23,fg,0.2,center);
    const state=r.muted || (r.unread?(r.state==='done'?'已完成 · 未读':'异常 · 未读'):
      r.state==='wait'?({ReviewPrompt:'等待审阅',BrowserPrompt:'等待浏览器',InputPrompt:'等待你回应'}[r.prompt]||(r.input?'等待你回应':'等待工具授权')):BellMenu.names[r.state]);
    const tone=r.muted?gray:r.unread && r.state==='done'?0x76baff:status[r.state];
    const quick=slim && r.closable;
    const title=label(r.name,76,top-1,slim?162:246,slim?14:16,white,0.32,0,true);
    if(r.short) title.toolTip=r.name;
    const sub=top+(slim?19:23);
    const agent=tr(r.sourceName||provider.name);
    const source=r.short ? agent+' · '+r.short : agent;
    const providerLabel=label(source+'  ·',76,sub,180,12,gray);
    providerLabel.toolTip=source;
    const offset=Math.min(180,Math.ceil(providerLabel.fittingSize.width))+3;
    label(state,76+offset,sub,slim?258-offset:122,12,tone,0.15);
    const ageText=BellNative.duration(r.duration || r.age+(r.state==='wait'?'':'前'));
    const linked=r.route && !v.demo;
    label(ageText+(!v.detail?'  ›':''),slim?239:330,top+1,slim?92:140,12,gray,0,right);
    const visit=v.demo?'模拟定位':r.route==='app'?'切回应用  ↗':r.route?'回到会话  ↗':v.readOnly?'查看进度':r.unread?'查看详情':'手动定位';
    if(!v.detail) button('progress','',18,top-3,slim?316:454,48,r,null,white,12,'查看进度和提醒原因');
    if(slim) {
      if(quick) {
        const hint=r.unread?'标为已读并收起':'归档本次记录，不改变授权状态';
        glyph(r.unread?'checkmark.circle':'archivebox',344,top+8,18,18,gray,hint);
        button('file','',336,top,34,36,r,null,white,13,hint);
      }
      const go=button(r.muted?'restore':'visit',r.muted?'恢复提醒':visit,376,top+3,96,30,r,fill,white,12);
      if(r.route==='app') go.toolTip=tr('只切回正在运行的应用，不切换会话');
      else if(linked && !r.muted) {
        const app=({codex:'Codex',iterm:'iTerm2',orca:'Orca'})[r.route];
        go.toolTip=BellNative.english?'Return to '+app+' · Click the title for progress':'回到 '+app+' · 点会话名查看进度';
      }
    } else if(v.detail) {
      label(r.reason,20,y+65,450,12,gray);
      box(20,y+89,452,30,8,0x182333);
      glyph('bell',30,y+97,14,14,0xb7d7ff,'提醒');
      const notice=label(tr('提醒')+' · '+tr(r.notice),52,y+95,410,12,0xb7d7ff,0.12);
      notice.toolTip=tr(r.notice);
      if(v.timeline.length) {
        line(y+132);
        v.timeline.forEach((entry,i)=>{
          const top=y+139+i*24, latest=i===v.timeline.length-1;
          box(24,top+7,6,6,3,latest?status[r.state]:0x70707b);
          label(entry.name,40,top,210,12,latest?white:gray);
          label(entry.time,312,top,158,12,gray,0,right);
        });
      }
      button('back','返回列表',20,y+v.stride-29,108,26,r,fill,white,12);
      if(linked) button('visit',visit,344,y+v.stride-29,128,26,r,fill,white,12);
      else if(v.demo && r.state==='wait') button('finish','模拟已处理',336,y+v.stride-29,136,26,r,white,dark,12);
      else if(!v.demo && !r.route) label('请按来源和会话编号手动查找',152,y+v.stride-25,316,12,gray,0,right);
    } else {
      button('visit',visit,20,y+72,178,34,r,white,dark);
      if(v.readOnly && linked) button('progress','查看进度',208,y+72,164,34,r);
      if(!v.readOnly) {
        button('snooze','1 分钟后提醒',208,y+72,164,34,r);
        button('dismiss','本次忽略',382,y+72,90,34,r,null,gray);
      }
    }
  }
  function toggle(action,title,on,y) {
    const x=432;
    box(x,y+11,36,21,10.5,on?0x34c759:0x47474c);
    box(x+(on?17:2),y+13,17,17,8.5,0xffffff);
    button(action,'',18,y,454,42,null,null,white,13,tr(title)+(BellNative.english?(on?', on':', off'):(on?'，已开启':'，已关闭')));
  }
  function options(labels,actions,index,y,w) {
    const left=468-w*labels.length;
    box(left-3,y+6,w*labels.length+6,31,9,fill);
    labels.forEach((text,i)=>{
      if(i===index) box(left+i*w,y+9,w,25,7,0x525257);
      button(actions[i],text,left+i*w,y+8,w,27,null,null,i===index?white:gray,12);
    });
  }
  function setting(symbol,text,y) {
    glyph(symbol,22,y+11,21,21,gray);
    label(text,53,y+11,172,14,white,0.16);
  }
  function drawSettings(v,p,controls,reduced) {
    label('AgentBell 设置',20,10,200,16,white,0.35);
    label(v.demo?'仅本次演示':'自动保存到本机',300,13,170,12,gray,0,right);
    line(43);
    setting('menubar.rectangle','常驻显示',48);
    options(['灵动岛','仅菜单栏'],['view-island','view-menu'],controls.islandMode?0:1,48,90);
    if(v.readOnly) {
      if(controls.islandMode) {
        setting('checkmark.circle','正常结束时展开',91);
        toggle('finishAlert','正常结束时展开',p.finish,91);
      } else {
        setting('play.circle','小猫旁的数字',91);
        label('执行中的会话数',250,103,220,12,gray,0,right);
      }
    } else if(!v.demo) {
      const title=controls.islandMode?'灵动岛提醒':'系统通知';
      setting('bell',title,91);
      toggle('alerts',title,controls.alerts,91);
    } else {
      setting('bell','桌面提醒',91);
      label('演示模式不发送通知',250,103,220,12,gray,0,right);
    }
    if(!v.demo) {
      setting('textformat','显示会话标题',134);
      toggle('titles','显示会话标题',p.titles,134);
    }
    if(controls.islandMode) {
      const y=v.demo?134:177;
      setting('cursorarrow','悬停展开',y);
      toggle('hover','悬停展开',p.hover,y);
      setting('sparkles','收放动画',y+43);
      if(reduced) label('系统已开启减少动态效果',238,y+55,232,12,gray,0,right);
      else toggle('motion','收放动画',p.motion,y+43);
      setting('timer','无人操作时收起',y+86);
      options(['3 秒','7 秒','15 秒','手动'],BellIsland.delays.map(d=>'delay-'+d),
        BellIsland.delays.indexOf(p.delay),y+86,52);
    }
    const footer=v.height-60;
    const y=footer-177;
    function choices(key,labels,top,w) {
      const values=AgentBell.windows[key];
      options(labels,values.map(n=>key+'-'+n),values.indexOf(p[key]),top,w);
    }
    setting('clock','空闲后隐藏',y);
    choices('idle',['5 分钟','15 分钟','30 分钟','1 小时'],y,62);
    setting('checkmark.circle','未读结果保留',y+43);
    choices('keep',['30 分钟','2 小时','24 小时'],y+43,72);
    setting('list.bullet','每页最多显示',y+86);
    choices('limit',['3 条','5 条','8 条'],y+86,72);
    setting('globe','语言',y+129);
    options(['English','简体中文'],['language-en','language-zh'],BellNative.english?0:1,y+129,90);
    line(footer);
    const source=v.demo?'模拟会话':controls.recent?'近 24 小时 · 只读':controls.peers?'Codex 与其他助手 · 只读':v.readOnly?(controls.following?'当前 Codex 会话 · 只读':'Codex 日志 · 只读'):'本地 Hook 信号';
    label(source,20,footer+7,214,12,gray);
    const {state,text,time}=controls.version;
    const hint=BellNative.english?controls.version.hint.replace('面板脚本 · 运行中','Panel · Running').replace('本地','Local').replace(/未知/g,'Unknown'):controls.version.hint;
    label(BellNative.english?'Checked '+time:time+' 已检查',230,footer+7,107,11,gray,0,center);
    const tint=state==='same'?status.busy:state==='changed'?amber:gray;
    const icon=state==='same'?'checkmark.circle':state==='changed'?'arrow.clockwise.circle':'questionmark.circle';
    glyph(icon,22,footer+32,15,15,tint);
    label(text,40,footer+29,206,12,tint,0.12).toolTip=hint;
    button('checkVersion','重新检查',242,footer+25,83,27,null,null,0xb7d7ff,12,
      BellNative.english?'Check version, '+tr(text):'重新检查本地版本，'+text).toolTip=hint;
    if(!v.demo) button('setup','接入与诊断  ›',352,footer+12,118,32,null,fill,white,13);
  }
  function topBar(v,w,{band,catWidth,countWidth},inMenu) {
    const mid=Math.floor(band/2);
    catSize=v.open?24:18;
    const catX=v.open?18:(catWidth-catSize)/2;
    catWaiting=v.waiting>0;
    cat=picture('agentbell',catX,mid-catSize/2,catSize,catWaiting);
    if(!cat) glyph('bell.fill',v.open?21:catX,mid-9,18,18,amber,'AgentBell');
    if(!v.open) {
      label(String(v.running),w-countWidth,mid-9,countWidth,12,v.running?status.busy:gray,0.3,center);
      const waiting=catWaiting?' · '+tr('等你回应')+' '+v.waiting:'';
      const expand=button('expand','',0,0,w,band,null,null,white,13,BellNative.english?v.running+' running'+waiting+', expand':'执行中 '+v.running+' 个会话'+waiting+'，展开');
      // Keep the meaning available on hover without spending a menu-bar slot.
      expand.toolTip=v.running+' running'+waiting+(BellNative.english?' · Click to expand':' · 点击展开');
    } else {
      label('AgentBell',48,mid-9,80,13,white,0.3);
      const moreX=inMenu?w-169:114;
      glyph('ellipsis.circle',moreX+7,mid-9,18,18,gray);
      button('more','',moreX,0,32,band,null,null,white,13,'更多 · 会话来源、操作和退出');
      const back=v.settings;
      glyph(back?'chevron.left':'gearshape',w-125,mid-9,18,18,gray);
      label(back?'返回':'设置',w-104,mid-9,56,12,gray,0.15);
      button(back?'return':'settings','',w-132,0,86,band,null,null,white,13,back?'返回':'设置');
      button('collapse','⌃',w-45,mid-12,30,24,null,null,gray,14);
    }
  }
  function display(state,view,demo,now,controls={}) {
    const inMenu=!controls.islandMode;
    const win=inMenu && statusButton.window;
    const screen=win && ObjC.unwrap(win.screen) ? win.screen : $.NSScreen.screens.objectAtIndex(0);
    const anchor=inMenu && BellIsland.menuGeometry(screen.visibleFrame,win.frame);
    const available=inMenu?anchor.top-screen.visibleFrame.origin.y-anchor.band:screen.visibleFrame.size.height;
    const v=state.layout(view,demo,now,available-16,controls.islandMode,tr);
    const g=anchor || BellIsland.geometry(screen.frame,screen.safeAreaInsets?.top,
      screen.auxiliaryTopLeftArea,screen.auxiliaryTopRightArea,v.running);
    v.readOnly=view.readOnly;
    v.waiting=view.waiting;
    const width=v.open?g.expanded:g.compact;
    height=g.band+(v.open?v.height:0);
    const x=inMenu?g.x:v.open?Math.round(g.center-width/2):g.compactX;
    const reduced=Boolean($.NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion);
    const key=JSON.stringify([BellNative.english,g,v,demo,view.canDiscover,view.recent,v.open?view.step:0,v.settings?[state.prefs,controls,reduced]:null]);
    if(key===stamp) return;
    stopRing();
    const old=canvas;
    const frame=$.NSMakeRect(x,g.top-height,width,height);
    const start=panel.frame;
    const animate=stamp && state.prefs.motion && !reduced && !controls.testing &&
      Math.round(start.origin.y+start.size.height)===g.top &&
      (start.size.height!==height || start.size.width!==width);
    if(!animate) panel.setFrameDisplay(frame,false);
    panel.hasShadow=!!v.open;
    // Stretch the black backing during native window animation. The top stays square.
    offset=0;
    const content=panel.contentView;
    if(!old) {
      canvas=content;
      const black=box(0,0,width,height,12,dark);
      black.autoresizingMask=$.NSViewWidthSizable|$.NSViewHeightSizable;
      cap=box(0,0,width,13,0,dark);
      cap.autoresizingMask=$.NSViewWidthSizable|$.NSViewMinYMargin;
    }
    cap.hidden=inMenu;
    const dx=animate?x-start.origin.x:0;
    const dy=animate?start.size.height-height:0;
    canvas=$.NSView.alloc.initWithFrame($.NSMakeRect(dx,dy,width,height));
    buttons.clear();
    topBar(v,width,g,inMenu);
    offset=g.band;
    if(v.open) {
      if(v.settings) drawSettings(v,state.prefs,controls,reduced);
      else drawContent(v,view);
    }
    if(old) old.removeFromSuperview;
    content.addSubview(canvas);
    if(!panel.visible) panel.orderFrontRegardless;
    if(animate) {
      canvas.alphaValue=0;
      $.NSAnimationContext.beginGrouping;
      try {
        $.NSAnimationContext.currentContext.duration=v.open?0.20:0.15;
        panel.animator.setFrameDisplay(frame,true);
        canvas.animator.setFrameOrigin($.NSMakePoint(0,0));
        canvas.animator.alphaValue=1;
      } finally { $.NSAnimationContext.endGrouping; }
    }
    if(cat && state.prefs.motion && !reduced && !controls.testing && !v.settings &&
       (!stamp || (v.open && start.size.width<width) || view.added.length)) {
      ringTimer=$.NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(
        .105,target,'ringTick:',null,true);
    }
    panel.invalidateShadow;
    stamp=key;
  }
  function drawContent(v,view) {
    line(49);
    function tab(key,title,x,width,hint) {
      const selected=v.tab===key;
      const b=button(key,title,x,7,width,34,null,null,selected?white:gray,14);
      b.toolTip=tr(hint);
      if(selected) box(x+12,48,width-24,2,1,white);
    }
    tab('active',tr('活跃')+'  '+v.active,8,80,'执行中、未解决的请求、未读结果和异常');
    tab('todo',tr('待处理')+'  '+v.count,88,94,'明确的交互提示和到期提醒');
    tab('all',tr('全部')+'  '+v.total,182,80,'当前会话，包括暂时空闲和静音的会话');
    if(view.canDiscover) {
      if(v.readOnly) label('只读',255,14,68,12,gray,0.25,right);
      const recent=button('recent','汇总近 24 小时',330,9,140,30,null,fill,white,12);
      recent.toolTip=tr('只读查看近期 Codex 日志和已接入的助手，切换后暂停桌面提醒');
    } else if(v.readOnly) label(view.recent?'近 24 小时 · 只读':'只读进度',310,14,160,12,gray,0.25,right);
    if(v.demo) label('演示模式',340,14,130,12,amber,0.25,right);
    if(v.summary) {
      box(20,56,452,28,8,0x182333);
      const recap=label(BellNative.recap(v.summary),30,61,432,12,0xb7d7ff,0.18);
      recap.toolTip=BellNative.recap(v.summary);
    }
    if(!v.rows.length) {
      const message=!v.total?(v.hasSignals?'暂时没有新任务':v.readOnly?'等待会话进度':'等待接入'):
        v.tab==='active'?'暂时没有活跃会话':'暂时没有需要回应的会话';
      label(message,20,73,452,15,white,0.25,center);
      if(v.total) button('all',BellNative.english?'Show all ('+v.total+')':'查看全部 '+v.total+' 个会话',156,103,180,28);
      else if(v.hasSignals) label('收到新进度后，会话会自动出现',20,105,452,12,gray,0,center);
      else if(v.readOnly) label('近 24 小时未读到有效的轮次信号',20,105,452,12,gray,0,center);
      else button('setup','接入与诊断',174,103,144,28);
    }
    v.rows.forEach((row,i)=>{
      if(i) line(54+v.extra+i*v.stride);
      drawRow(row,54+v.extra+i*v.stride,v);
    });
    if(v.footer) {
      line(v.height-41);
      if(v.demo) button('advance',tr(BellMenu.demoButtons[view.step])+'  ›',10,v.height-35,140,28,null,null,amber,12);
      if(v.pages>1) {
        if(v.page) button('prev','上一页',262,v.height-35,72,27,null,fill,white,12);
        label((v.page+1)+' / '+v.pages,336,v.height-30,60,12,gray,0,center);
        if(v.page+1<v.pages) button('next','下一页',398,v.height-35,72,27,null,fill,white,12);
      }
    }
  }
  function hide() {
    stopRing();
    panel.orderOut(null);
    stamp='';
    buttons.clear();
  }
  return {display,hide,panel,buttons,ringTick};
}
