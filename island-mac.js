// One nonactivating AppKit panel. No web view, global event taps or screen capture.
function createIslandPanel(target) {
  const panel=$.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer(
    $.NSMakeRect(0,0,140,28),$.NSWindowStyleMaskNonactivatingPanel,$.NSBackingStoreBuffered,false);
  panel.opaque=false;
  panel.backgroundColor=$.NSColor.clearColor;
  panel.hasShadow=true;
  panel.hidesOnDeactivate=false;
  panel.becomesKeyOnlyIfNeeded=true;
  panel.level=$.NSFloatingWindowLevel;
  panel.collectionBehavior=$.NSWindowCollectionBehaviorCanJoinAllSpaces |
    $.NSWindowCollectionBehaviorFullScreenAuxiliary | $.NSWindowCollectionBehaviorIgnoresCycle;
  panel.excludedFromWindowsMenu=true;
  const tracking=$.NSTrackingArea.alloc.initWithRectOptionsOwnerUserInfo(
    $.NSMakeRect(0,0,0,0),$.NSTrackingMouseEnteredAndExited | $.NSTrackingActiveAlways |
    $.NSTrackingInVisibleRect,target,null);
  panel.contentView.addTrackingArea(tracking);
  const color=hex=>$.NSColor.colorWithSRGBRedGreenBlueAlpha(
    (hex>>16)/255,((hex>>8)&255)/255,(hex&255)/255,1);
  const white=0xf6f6f9,gray=0xaaabb7,amber=0xffc567,dark=0x111114,fill=0x29292f;
  const tones={
    claude:[0x4a2a21,0xff9366],codex:[0x233553,0xb0cbff],
    gemini:[0x392859,0xcbaaff],antigravity:[0x164639,0x84e6c9]
  };
  const status={wait:amber,verify:0xe4ab70,busy:0x6ae0b9,failed:0xd3a2ff,done:gray,unknown:gray};
  const buttons=new Map();
  // Use the 64-bit AppKit alignment values consistently across JXA versions.
  const center=1,right=2;
  let generation=0,stamp='',canvas,height;
  // Coordinates within the panel are expressed from the top left.
  function rect(x,y,w,h) { return $.NSMakeRect(x,height-y-h,w,h); }
  function box(x,y,w,h,r,bg) {
    const b=$.NSBox.alloc.initWithFrame(rect(x,y,w,h));
    b.boxType=$.NSBoxCustom;
    b.borderType=$.NSNoBorder;
    b.fillColor=color(bg);
    b.cornerRadius=r;
    b.borderWidth=0;
    canvas.addSubview(b);
  }
  function label(text,x,y,w,size,fg=white,weight=0,align=0) {
    const t=$.NSTextField.labelWithString(text);
    t.font=$.NSFont.systemFontOfSizeWeight(size,weight);
    t.textColor=color(fg);
    t.alignment=align;
    t.lineBreakMode=$.NSLineBreakByTruncatingTail;
    t.frame=rect(x,y,w,size+7);
    canvas.addSubview(t);
    return t;
  }
  function button(action,text,x,y,w,h,row,bg=fill,fg=white,size=13) {
    if(bg!==null) box(x,y,w,h,Math.min(11,h/2),bg);
    const b=$.NSButton.buttonWithTitleTargetAction(text,target,'islandAction:');
    b.frame=rect(x,y,w,h);
    b.bordered=false;
    if(action==='collapse') {
      b.image=$.NSImage.imageWithSystemSymbolNameAccessibilityDescription('chevron.up','收起');
      b.imagePosition=$.NSImageOnly;
    }
    b.font=$.NSFont.systemFontOfSizeWeight(size,0.23);
    b.contentTintColor=color(fg);
    b.tag=++generation;
    b.accessibilityLabel=(row?row.name+' · ':'')+(action==='collapse'?'收起':text);
    buttons.set(generation,{action,row,button:b});
    canvas.addSubview(b);
  }
  function line(y) { box(20,y,452,1,0,0x2c2c30); }
  function drawRow(r,y,v) {
    const provider=AgentBell.providers[r.source];
    const [bg,fg]=tones[r.source];
    const slim=v.all&&!v.detail;
    const size=slim?36:42;
    const top=y+(slim?12:16);
    box(20,top,size,size,12,bg);
    label(provider.mark,20,top+(slim?4:6),size,slim?21:23,fg,0.2,center);
    const state=r.muted || (r.state==='wait'?(r.input?'等待你回应':'等待工具授权'):BellMenu.names[r.state]);
    label(r.name,76,top-1,slim?194:265,slim?14:16,white,0.32);
    const sub=top+(slim?19:23);
    const providerLabel=label(provider.name+'  ·',76,sub,110,12,gray);
    const offset=Math.ceil(providerLabel.fittingSize.width)+3;
    label(state,76+offset,sub,122,12,r.muted?gray:status[r.state],0.15);
    label(r.age,slim?274:338,top+(slim?8:1),slim?90:132,12,gray,0,right);
    const visit=v.demo?'模拟定位':r.route?'回到会话  ↗':'手动定位';
    if(slim) {
      button(r.muted?'restore':'visit',r.muted?'恢复提醒':visit,376,top+3,96,30,r,fill,white,12);
    } else if(v.detail) {
      label(v.demo?'已模拟定位 · '+r.reason:'请按来源和会话编号手动查找，未打开其他窗口。',20,y+66,450,12,gray);
      button('back','返回列表',20,y+87,108,26,r,fill,white,12);
      if(v.demo && r.state==='wait') button('finish','模拟已处理',336,y+87,136,26,r,white,dark,12);
    } else {
      button('visit',visit,20,y+72,178,34,r,white,dark);
      button('snooze','1 分钟后提醒',208,y+72,164,34,r);
      button('dismiss','本次忽略',382,y+72,90,34,r,null,gray);
    }
  }
  function display(state,view,demo,now) {
    const screen=$.NSScreen.screens.objectAtIndex(0);
    const frame=screen.visibleFrame;
    const v=state.layout(view,demo,now,frame.size.height-16);
    const width=v.open?492:demo?162:138;
    height=v.open?v.height:28;
    const x=Math.round(frame.origin.x+(frame.size.width-width)/2);
    const top=Math.floor(frame.origin.y+frame.size.height)-4;
    const key=JSON.stringify([x,top,v.open?view.step:0,v.open?v:[v.count,demo]]);
    if(key===stamp) return;
    const old=canvas;
    panel.setFrameDisplay($.NSMakeRect(x,top-height,width,height),false);
    canvas=$.NSView.alloc.initWithFrame(panel.contentView.bounds);
    buttons.clear();
    box(0,0,width,height,v.open?24:14,dark);
    if(!v.open) {
      const text=v.count?'●   '+v.count+' 个待处理':'AgentBell  ﹀';
      button('expand',(demo?'演示  ·  ':'')+text,0,0,width,height,null,null,v.count?amber:gray,12);
    } else {
      const icon=$.NSImage.imageWithSystemSymbolNameAccessibilityDescription('bell.fill','AgentBell');
      const bell=$.NSImageView.imageViewWithImage(icon);
      bell.frame=rect(21,16,20,20);
      bell.contentTintColor=color(amber);
      canvas.addSubview(bell);
      button('todo','待处理  '+v.count,48,10,88,33,null,null,v.all?gray:white,14);
      button('all','全部会话  '+v.total,145,10,112,33,null,null,v.all?white:gray,14);
      if(v.demo) label('演示',373,17,46,12,amber,0.25,right);
      button('collapse','⌃',438,12,34,28,null,fill,gray,16);
      line(52);
      box(v.all?153:57,51,v.all?96:70,2,1,white);
      if(!v.rows.length) {
        label(v.all?'等待接入':'暂时没有需要回应的会话',20,73,452,15,white,0.25,center);
        if(v.all) button('setup','接入与诊断',174,103,144,28);
        else button('all','查看全部会话',174,103,144,28);
      }
      v.rows.forEach((row,i)=>{
        if(i) line(54+i*v.stride);
        drawRow(row,54+i*v.stride,v);
      });
      if(v.footer) {
        line(height-41);
        if(v.demo) button('advance',BellMenu.demoButtons[view.step]+'  ›',10,height-35,140,28,null,null,amber,12);
        if(v.pages>1) {
          if(v.page) button('prev','上一页',262,height-35,72,27,null,fill,white,12);
          label((v.page+1)+' / '+v.pages,336,height-30,60,12,gray,0,center);
          if(v.page+1<v.pages) button('next','下一页',398,height-35,72,27,null,fill,white,12);
        }
      }
    }
    if(old) old.removeFromSuperview;
    panel.contentView.addSubview(canvas);
    if(!panel.visible) panel.orderFrontRegardless;
    panel.invalidateShadow;
    stamp=key;
  }
  function hide() {
    panel.orderOut(null);
    stamp='';
    buttons.clear();
  }
  return {display,hide,panel,buttons};
}
