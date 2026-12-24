'use strict';

const root=document.querySelector('#app'), message=document.querySelector('#message');
const send=window.bell.send;
let view, tab='active', page='home', detail='', hosts=[], timer, focusAfter=null;
const t=(en,zh)=>view.prefs.lang==='zh'?zh:en;
function node(tag,cls,text) {
  const el=document.createElement(tag);
  if(cls) el.className=cls;
  if(text!==undefined) el.textContent=text;
  return el;
}
function image(id) {
  const img=node('img');
  img.alt='';
  img.src='../icons/'+(['agentbell','codex','claude'].includes(id)?id:'agentbell')+'.png';
  return img;
}
function button(cls,label,cmd,key='',icon='') {
  const el=node('button',cls,label);
  el.type='button';
  el.dataset.cmd=cmd;
  el.dataset.key=key;
  if(icon){
    el.setAttribute('aria-label',label); el.title=label;
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path=document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true');
    path.setAttribute('d',icon);
    svg.append(path); el.replaceChildren(svg);
  }
  return el;
}
function notify(text) {
  clearTimeout(timer);
  message.textContent=text;
  message.hidden=false;
  timer=setTimeout(()=>{message.hidden=true;},3200);
}
const gear='M9 4L10 2H14L15 4L18 6L20 6L22 10L20 12L20 13L22 15L20 19L17 18L15 20L14 22H10L9 20L6 18L4 19L2 15L4 13V11L2 9L4 5L7 6Z M15.5 12A3.5 3.5 0 1 1 8.5 12A3.5 3.5 0 1 1 15.5 12';
const back='M15 5L8 12L15 19';
function header() {
  const bar=node('header');
  if(page==='home') {
    const logo=node('span','logo'+(view.waiting?' dot':''));
    logo.append(image('agentbell'));
    bar.append(logo,node('b','brand','AgentBell'));
    if(!view.prefs.live) bar.append(node('small','demo',t('DEMO','演示')));
  } else {
    bar.append(button('icon',t('Back','返回'),'back','',back),
      node('b','brand',page==='settings'?t('Settings','设置'):t('Session','会话详情')));
  }
  const counter=node('div','count');
  const n=node('b','',view.running); n.id='running';
  counter.append(n,node('span','',t('running','执行中')));
  bar.append(counter);
  if(page!=='settings') bar.append(button('icon',t('Settings','设置'),'settings','',gear));
  bar.append(button('icon',t('Hide in tray','收回托盘'),'hide','','M5 5L19 19M5 19L19 5'));
  return bar;
}
function item(row) {
  const entry=node('div','session');
  entry.dataset.state=row.state;
  const open=button('open','','detail',row.identity);
  const logo=node('span','agent '+row.source);
  logo.append(image(row.source));
  const name=node('span','name',row.name);
  name.title=row.name;
  const info=node('span','info');
  const provider=row.source==='claude'?'Claude Code':'Codex';
  info.append(name,node('span','sub',provider+' · '+row.age));
  open.append(logo,info,node('span','pill',row.muted?t('Muted','静音'):row.label));
  entry.append(open);
  if(row.resume) entry.append(button('icon resume',t('Return to Codex','回到 Codex'),'resume',row.key,'M6 18L18 6M7 6H18V17'));
  else open.append(node('span','chev','›'));
  return entry;
}
function list() {
  const sets={active:view.rows.filter(r=>r.active),inbox:view.rows.filter(r=>r.pending),all:view.rows};
  const nav=node('nav');
  for(const [id,text] of [['active',t('Active','活跃')],['inbox',t('Inbox','待处理')],['all',t('All','全部')]]) {
    const el=button('tab',text,'tab',id);
    el.append(node('span','total',sets[id].length));
    el.setAttribute('aria-pressed',String(id===tab));
    nav.append(el);
  }
  const main=node('main','sessions');
  if (view.partial) main.append(node('p','warning',t('Some signals could not be read. Showing available sessions.','部分信号读取受限，仅列出可用会话。')));
  const empty=sets[tab].length===0;
  for(const row of sets[tab]) main.append(item(row));
  if(empty) {
    const blank=node('div','empty');
    const all=sets.all.length===0;
    blank.append(image('agentbell'),node('h2','',all?t('No sessions yet','还没有会话'):
      tab==='inbox'?t('All caught up','暂时没有待处理'):t('All quiet','暂无活跃会话')),
      node('p','',all?t('Run a task in Codex or connect Claude Code in Settings.','在 Codex 里发起任务，或在设置中接入 Claude Code。'):
        t('Open All to see recent and muted sessions.','点「全部」查看近期和已静音的会话。')));
    blank.append(button('secondary',all?t('Connections','接入设置'):t('Show all','查看全部'),
      all?'settings':'tab',all?'':'all'));
    main.append(blank);
  }
  const foot=node('footer');
  if(view.prefs.live) {
    foot.append(node('span','sub',t('Local · Last 24 hours','本机 · 近 24 小时')),
      button('secondary',t('Refresh','刷新'),'refresh'));
  } else {
    foot.append(button('text',view.resolved?t('Replay demo','重播演示'):t('Try the prompt','试试待处理'),
      view.resolved?'restart':'tab',view.resolved?'':'inbox'),
      button('primary',t('See local sessions','查看本机会话'),'live'));
  }
  root.append(nav,main,foot);
}
function details(row) {
  const main=node('main','details');
  main.dataset.state=row.state;
  main.append(node('h2','',row.name),node('p','sub',
    (row.source==='claude'?'Claude Code':'Codex')+(row.short && !row.name.endsWith(row.short)?' · '+row.short:'')+' · '+row.age));
  const block=node('div','block');
  block.append(node('b','',row.reason), node('p','',row.notice));
  main.append(block,node('h3','',t('Recent activity','最近信号')));
  for(const event of row.history.slice().reverse()) {
    const line=node('div','signal');
    line.append(node('span','',event.label),node('span','sub',event.age));
    main.append(line);
  }
  if(!row.resolve && !row.resume) main.append(node('p','hint',view.prefs.live?
    t('No verified return link. Check the original app or terminal.','没有可核对的跳转目标，请回到原应用或终端查看。'):
    t('Sample session. Nothing runs on your PC.','模拟会话，不会执行真实操作。')));
  const foot=node('footer','actions');
  if(row.muted) foot.append(button('secondary',t('Unmute','恢复提醒'),'restore',row.key));
  if(row.pending) foot.append(button('secondary',t('Snooze 1m','稍后 1 分钟'),'snooze',row.key),
    button('secondary',t('Dismiss','本次忽略'),'dismiss',row.key));
  if(row.closable) foot.append(button('secondary',t('Archive','归档'),'archive',row.key));
  if(row.resolve) foot.append(button('primary',t('Mark resolved','模拟已处理'),'resolve',row.key));
  else if(row.resume) foot.append(button('primary',t('Resume ↗','回到会话 ↗'),'resume',row.key));
  if(!foot.children.length) foot.append(button('secondary',t('Back to list','返回列表'),'back'));
  root.append(main,foot);
}
function preference(key,label,value) {
  const row=node('div','setting');
  const toggle=button('secondary',value,'pref',key);
  toggle.dataset.pref=key;
  toggle.setAttribute('aria-label',label+' · '+value);
  row.append(node('span','',label),toggle);
  return row;
}
function settings() {
  const p=view.prefs;
  const main=node('main','settings');
  const on=value=>value?t('On','开启'):t('Off','关闭');
  main.append(preference('lang','Language · 语言',t('English','简体中文')),
    preference('titles',t('Show Codex titles','显示 Codex 标题'),on(p.titles)),
    preference('alerts',t('Desktop alerts','桌面提醒'),on(p.alerts)),
    preference('idle',t('Hide idle sessions after','空闲后隐藏'),p.idle+t(' min',' 分钟')));
  main.append(node('h3','',t('Connections','接入与诊断')));
  if(p.live) {
    for (const h of hosts) {
      const row=node('div','setting'), lead=node('span','info');
      const note=h.error?t('Check configuration and folder','请检查配置文件和目录'):
        h.active?(h.last?t('Signal received','已收到信号'):t('Check /hooks in a new session','请在新会话检查 /hooks')):
        h.installed?t('Not connected','尚未接入'):t('Settings folder not found','未检测到设置目录');
      lead.append(node('span','',h.source==='codex'?'Codex':'Claude Code'),node('span','sub',note));
      row.append(lead);
      if(!h.error) row.append(button('secondary',h.active?t('Disconnect…','断开…'):t('Preview…','预览接入…'),'hook',h.source));
      main.append(row);
    }
    main.append(node('p','hint',t('Logs show progress only. Alerts need explicit hook prompts. Codex permission requests stay unverified.',
      '日志仅显示进度。只有明确的 Hook 提示会提醒。Codex 授权请求只标为待核实。')));
  } else main.append(node('p','hint',t('Demo uses fictional tasks. Local mode reads recent Codex progress and connected hooks on this PC. No alerts in demo.',
    '演示仅含虚构任务，不发通知。切换到本机后读取近期 Codex 进度和已接入的 Hook。')));
  if(view.prefsError) main.append(node('p','warning',t('Unable to load or save preferences.','无法读取或保存偏好。')));
  const foot=node('footer');
  foot.append(button('text',t('Quit AgentBell','退出 AgentBell'),'quit'),
    button('secondary',p.live?t('Try demo','试用演示'):t('See local sessions','查看本机会话'),'live'));
  root.append(main,foot);
}
function render() {
  const old=document.activeElement;
  const scroll=root.querySelector('main')?.scrollTop || 0;
  const desired=focusAfter || old.dataset;
  focusAfter=null;
  const row=view.rows.find(r=>r.identity===detail);
  if(page==='detail' && !row) page='home';
  root.replaceChildren(header());
  if(page==='home') list();
  else if(page==='detail') details(row);
  else settings();
  const main=root.querySelector('main');
  main.scrollTop=scroll;
  document.documentElement.lang=t('en','zh-CN');
  if(desired.cmd) Array.from(root.querySelectorAll('button')).find(b=>b.dataset.cmd===desired.cmd && b.dataset.key===desired.key)?.focus({preventScroll:true});
}
function show(where) {
  page=where;
  if(where==='home' && detail) focusAfter={cmd:'detail',key:detail};
  render();
  root.querySelector('main').scrollTop=0;
}
async function loadHosts() {
  hosts=await send('connections') || [];
  if(page==='settings') render();
}
async function act(el) {
  const {cmd,key}=el.dataset;
  if(cmd==='hide'||cmd==='quit') return send(cmd);
  if(cmd==='settings') {show('settings'); return loadHosts();}
  if(cmd==='back') return show('home');
  if(cmd==='tab') {tab=key; detail='';return show('home');}
  if(cmd==='detail') {detail=key;return show('detail');}
  if(cmd==='refresh') {await send('refresh');notify(t('Refreshed','已刷新'));return;}
  if(cmd==='hook') {
    const active=hosts.find(h=>h.source===key)?.active;
    const status=await send('hook',key,active?'uninstall':'setup');
    if(status!=='cancelled') notify(status==='updated'?
      (active?t('Disconnected','已断开'):t('Check /hooks in a new session','请在新会话检查 /hooks')):
      status==='unchanged'?t('Already up to date','已是最新'):t('Configuration changed or unavailable. Check the host.','配置已变更或不可用，请在宿主核对。'));
    return loadHosts();
  }
  if(cmd==='pref') {
    const p=view.prefs;
    const value=key==='lang'?t('zh','en'):key==='idle'?({5:15,15:30,30:60,60:5})[p.idle]:!p[key];
    return send('pref',key,value);
  }
  const ok=cmd==='live'?await send('pref','live',!view.prefs.live):await send(cmd,key);
  if(!ok) return notify(t('Session changed or unavailable. Refresh and try again.','会话已变化或不可用，请刷新后重试。'));
  if(cmd!=='resume') {tab='active';detail='';show('home');}
}
root.addEventListener('click',event=>{
  const el=event.target.closest('button');
  if (el) act(el).catch(()=>notify(t('Action unavailable','操作暂不可用')));
});
window.addEventListener('keydown',e=>{
  if(e.key==='Escape') page==='home'?send('hide'):show('home');
});
window.bell.listen(next=>{
  if(next.goInbox) {page='home';tab='inbox';detail='';}
  if(!next.goInbox && JSON.stringify(next)===JSON.stringify(view)) return;
  view=next;
  render();
});
