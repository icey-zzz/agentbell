'use strict';

const {app, BrowserWindow, Tray, Menu, screen, nativeImage, ipcMain, shell, dialog} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const {pathToFileURL} = require('node:url');
const {createReader} = require('./recent.cjs');
const hooks = require('./hooks.cjs');
const {createModel, position, badgeBitmap} = require('./model.cjs');

const test = process.argv.includes('--self-test');
const windows = process.platform==='win32';
const home = path.join(__dirname,'index.html');
const icon = name=>path.join(__dirname,'../icons',name+'.png');
const isolated = test ? fs.mkdtempSync(path.join(os.tmpdir(),'bell-check-')) : null;
if (isolated) app.setPath('userData',isolated);
const file = path.join(app.getPath('userData'),'windows.json');
app.enableSandbox();
app.disableHardwareAcceleration();
app.setAppUserModelId('app.agentbell.windows');
let win, tray, model, view, quitting=false, confirming=false, prefsError=false;
let badgeKey='', contextKey='', ringing, tick, balloon=false;
const msg = (en,zh)=>view.prefs.lang==='zh'?zh:en;

function load() {
  if (test) return {};
  try {
    const st=fs.lstatSync(file,{throwIfNoEntry:false});
    if (!st) return {};
    if (!st.isFile() || st.nlink!==1 || st.size>512*1024) throw Error();
    return JSON.parse(fs.readFileSync(file,'utf8'));
  } catch { prefsError=true; return {}; }
}
function save() {
  if (test) return;
  const tmp=file+'.'+process.pid+'.tmp';
  try {
    fs.writeFileSync(tmp,JSON.stringify(model.settings()),{flag:'wx',mode:0o600});
    fs.renameSync(tmp,file);
    prefsError=false;
  } catch { prefsError=true; }
}

function show(inbox=false) {
  if (!win || win.isDestroyed() || !view) return;
  const cursor=screen.getCursorScreenPoint();
  const area=screen.getDisplayNearestPoint(cursor).workArea;
  const bounds=tray.getBounds();
  const anchor=bounds.width ? {x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2}
    : {x:area.x+area.width,y:area.y+area.height};
  win.setBounds(position(screen.getDisplayNearestPoint(anchor).workArea,anchor));
  if (inbox) win.webContents.send('bell:view',{...view,goInbox:true});
  win.show();
  win.focus();
}
function toggle() { if (win.isVisible()) win.hide(); else show(); }
function canOpen() {
  if (!windows || test) return false;
  try { return /^(?:OpenAI )?Codex(?: Desktop)?$/i.test(app.getApplicationNameForProtocol('codex://')); }
  catch { return false; }
}
function notify(lang) {
  if (!windows || test) return false;
  tray.displayBalloon({iconType:'custom',icon:icon('agentbell'),title:'AgentBell',noSound:true,
    content:lang==='zh'?'有会话需要你回应。点开小猫查看。':'A session needs your input. Click the cat to check.'});
  balloon=true;
  return true;
}
const icons=new Map();
function draw(pose='agentbell') {
  const count=Math.min(10,view.running);
  const key=[pose,count,!!view.waiting].join('-');
  if (key===badgeKey) return;
  if (!icons.has(key)) {
    const pixels=nativeImage.createFromPath(icon(pose)).resize({width:32,height:32}).toBitmap();
    icons.set(key,nativeImage.createFromBitmap(badgeBitmap(pixels,count,view.waiting),{width:32,height:32}));
  }
  tray.setImage(icons.get(key));
  badgeKey=key;
}
function ring() {
  clearInterval(ringing);
  const poses=['left','right','left','right','agentbell'];
  ringing=setInterval(()=>{
    if (quitting || !view.waiting) poses.length=0;
    if (!poses.length) { clearInterval(ringing); if(!quitting) draw(); return; }
    draw(poses.shift());
  },150);
}

function refresh() {
  const before=view;
  view={...model.refresh(),prefsError};
  if (balloon && (!view.waiting || !view.prefs.alerts || !view.prefs.live)) {
    tray.removeBalloon();
    balloon=false;
  }
  draw();
  if (view.added || (!view.prefs.live && view.waiting && !before?.waiting)) ring();
  tray.setToolTip('AgentBell'+(view.prefs.live?'':msg(' · Demo',' · 演示'))+
    msg(' · '+view.running+' running · '+view.waiting+' waiting',' · 执行中 '+view.running+' · 待处理 '+view.waiting));
  if (contextKey!==view.prefs.lang) {
    contextKey=view.prefs.lang;
    tray.setContextMenu(Menu.buildFromTemplate([
      {label:msg('Open AgentBell','打开 AgentBell'),click:()=>show()},
      {label:msg('Refresh','立即刷新'),click:()=>refresh()},
      {type:'separator'},{label:msg('Quit AgentBell','退出 AgentBell'),click:()=>app.quit()}
    ]));
  }
  if (win && !win.isDestroyed()) win.webContents.send('bell:view',view);
  return view;
}

// Only a main-process dialog can authorize a change. No user-supplied paths,
// hook programs, event lists or URLs are accepted over IPC.
function connections() {
  if (!view.prefs.live || test) return [];
  return hooks.hosts.map(source=>{
    try {
      const {installed,active,last}=hooks.plan(source);
      return {source,installed,active,last};
    } catch { return {source,error:true}; }
  });
}
async function connect(source,action) {
  if (test || !windows || !view.prefs.live || confirming || !hooks.hosts.includes(source) ||
      !['setup','uninstall'].includes(action)) return 'failed';
  confirming=true;
  try {
    const plan=hooks.plan(source,{action});
    if (!plan.changed) return 'unchanged';
    const add=action==='setup';
    const verb=add?msg('Connect','接入'):msg('Disconnect','断开');
    const lines=[plan.p,plan.command,...plan.added.map(s=>'+ '+s),...plan.removed.map(s=>'− '+s),
      msg('Existing settings are backed up on this PC. Review /hooks in a new session. Disconnect before moving the folder.',
        '已有设置会在本机备份。请打开新会话并检查 /hooks。移动目录前先断开。')];
    const result=await dialog.showMessageBox(win,{type:'question',title:'AgentBell',
      message:verb+' '+(source==='codex'?'Codex':'Claude Code')+'?',detail:lines.filter(Boolean).join('\n'),
      buttons:[msg('Cancel','取消'),verb],defaultId:0,cancelId:0});
    if (result.response!==1) return 'cancelled';
    return hooks.apply(plan)?'updated':'unchanged';
  } catch { return 'failed'; }
  finally { confirming=false; }
}

async function command(event,action,key,value) {
  if (event.sender!==win.webContents || !event.senderFrame ||
      event.senderFrame!==win.webContents.mainFrame ||
      event.senderFrame.url!==pathToFileURL(home).href || confirming) return null;
  if (action==='hide') { win.hide(); return; }
  if (action==='quit') { if(!test) app.quit(); return; }
  if (action==='refresh') return refresh();
  if (action==='connections') return connections();
  if (action==='hook') return connect(key,value);
  if (action==='pref') {
    if ((test && key==='live') || !model.change(key,value)) return false;
    save();
  } else if (action==='restart' && !view.prefs.live) model.reset();
  else {
    if (typeof key!=='string' || key.length>32) return false;
    refresh(); // Invalidate a stale action if the request or file has changed.
    const result=model.action(action,key);
    if (!result) return false;
    if (action==='resume') {
      if (typeof result!=='string' || !canOpen()) return false;
      try { await shell.openExternal(result); win.hide(); return true; }
      catch { return false; }
    }
    if (action==='archive' && view.prefs.live) save();
  }
  refresh();
  return true;
}

async function selfTest() {
  // Exercise actual tray, preload, keyboard-visible buttons and rendered state.
  // This mode is isolated, never reads the real profile or opens a destination.
  const result=await win.webContents.executeJavaScript(`(async()=>{
    async function wait(fn) {
      for(let i=0;i<80;i++){if(fn())return;await new Promise(r=>setTimeout(r,50));}
      throw Error('Panel test failed');
    }
    const get=s=>document.querySelector(s);
    await wait(()=>get('[data-state="wait"]'));
    if(typeof require!=='undefined' || typeof process!=='undefined') throw Error('Renderer not isolated');
    get('[data-state="wait"] .open').click();
    await wait(()=>get('[data-cmd="resolve"]'));
    get('[data-cmd="resolve"]').click();
    await wait(()=>get('#running')?.textContent==='2' && !get('[data-state="wait"]'));
    get('[data-cmd="settings"]').click();
    get('[data-pref="lang"]').click();
    await wait(()=>document.documentElement.lang==='zh-CN');
    return Array.from(document.images).every(i=>i.complete && i.naturalWidth>0)
      && document.documentElement.scrollWidth<=innerWidth;
  })()`);
  if (!result || tray.isDestroyed() || !win.isVisible() || view.waiting || view.running!==2)
    throw Error('Shell check failed');
  console.log('PASS AgentBell tray, isolated renderer, demo, counter and language');
}
async function start() {
  const saved=load();
  model=createModel({reader:createReader(),hooks,saved,locale:test?'en':app.getLocale(),canOpen,alert:notify});
  tray=new Tray(nativeImage.createFromPath(icon('agentbell')));
  tray.on('click',toggle);
  tray.on('balloon-click',()=>show(true));
  win=new BrowserWindow({width:428,height:588,frame:false,show:false,resizable:false,maximizable:false,
    backgroundColor:'#16171c',alwaysOnTop:true,skipTaskbar:true,icon:icon('agentbell'),
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,nodeIntegration:false,
      contextIsolation:true,devTools:false,webviewTag:false,partition:'agentbell-panel',spellcheck:false}});
  const wc=win.webContents;
  wc.session.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
  wc.session.setPermissionCheckHandler(()=>false);
  wc.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},
    (_details,callback)=>callback({cancel:true}));
  wc.setWindowOpenHandler(()=>({action:'deny'}));
  wc.on('will-navigate',e=>e.preventDefault());
  wc.on('will-attach-webview',e=>e.preventDefault());
  win.on('close',e=>{ if(!quitting) { e.preventDefault(); win.hide(); } });
  win.on('blur',()=>{if (!test && !confirming) win.hide();});
  ipcMain.handle('bell:command',command);
  await win.loadFile(home);
  refresh();
  show();
  if (test) { await selfTest(); app.quit(); return; }
  tick=setInterval(refresh,3000);
}
app.on('before-quit',()=>{
  quitting=true;
  clearInterval(tick); clearInterval(ringing);
  if (tray && !tray.isDestroyed()) tray.destroy();
});
app.on('second-instance',()=>show());
if ((!windows && !test) || !app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(start).catch(err=>{
  if(test) console.error(err);
  else dialog.showErrorBox('AgentBell','Cannot start AgentBell. Extract the entire ZIP to a local folder.\n请将完整压缩包解压到本地目录后重试。');
  app.exit(1);
});
