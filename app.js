'use strict';
const $ = id => document.getElementById(id);
const {parse, classify, labels, baseline} = AgentBell;
const demoTime = 1_800_000_000_000;
const states = {
  wait: ['等待处理','回到原窗口核实是否需要你确认。看板只观察，不会代你操作。','M5 17h14l-2-4V9a5 5 0 0 0-10 0v4zM10 20h4'],
  verify: ['待核实','系统可能自动处理。请查看原窗口，确认是否需要你。','M12 3a9 9 0 1 0 .01 0M9 9a3 3 0 1 1 4 3l-1 2m0 3h.01'],
  failed: ['执行异常','工具失败后仍可能继续执行，详情以原窗口为准。','M12 3L2 21h20zM12 9v5m0 3h.01'],
  busy: ['执行中','最近观察到活动，等待下一个信号。','M2 12h5l3-8 4 16 3-8h5'],
  done: ['本轮结束','结束信号只说明本轮停止，无法证明任务成功。','M5 12l5 5L20 7'],
  unknown: ['状态未知','可能在长时间运行，也可能已经离线。请检查原窗口。','M12 3a9 9 0 1 0 .01 0M12 7v5l3 2']
};
const keys = Object.keys(states);
const aliases = new Map();
let alerts, loadedOnce = false;
function connectAlerts() {
  alerts?.dispose();
  loadedOnce = false;
  alerts = createAlerts(id=>{
    $('help').close();
    tab(false);
    filter = '';
    focusId = id;
    render();
    const selected = document.querySelector('.row.selected');
    selected?.focus({preventScroll:true});
    $('detail').scrollIntoView({block:'nearest'});
  },render);
}
let lastView = '', rows = [], filter = '', focusId = '', handles = [], version = 0, source = 'demo', reading = false;
const item = (tag, cls, value) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (value !== undefined) el.textContent = value;
  return el;
};
function graphic(state, avatar) {
  const wrap = item('span', avatar ? 'bot' : 'icon');
  wrap.setAttribute('aria-hidden','true');
  // SVG uses only the internal state enum. File-derived strings go through textContent.
  const eyes = {failed:'M16 21l3 3m-3 0l3-3m6 0l3 3m-3 0l3-3',verify:'M16 21h3m6-1v4',wait:'M16 20v4m10-4v4',busy:'M15 23l3-3 2 2m3 0 2-2 3 3',done:'M15 22h4m5 0h4',unknown:'M15 21h3m7 1h3'}[state];
  wrap.innerHTML = avatar ?
    '<svg viewBox="0 0 44 44" fill="none"><rect width="44" height="44" rx="14" fill="var(--wash)"/><path d="M22 10v5M8 21v5m28-5v5" stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round"/><circle cx="22" cy="9" r="2.5" fill="var(--dot)"/><rect x="10" y="14" width="24" height="18" rx="6" fill="white" stroke="var(--accent)" stroke-width="2"/><path d="'+eyes+'" stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M19 28h6" stroke="var(--dot)" stroke-width="1.8" stroke-linecap="round"/></svg>' :
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+states[state][2]+'"/></svg>';
  return wrap;
}
function age(ts, now) {
  if (!ts) return '时间未知';
  const sec = Math.round((now-ts)/1000);
  if (sec < 0) return '时间异常';
  if (sec < 2) return '刚刚';
  if (sec < 60) return sec + ' 秒前';
  if (sec < 3600) return Math.floor(sec / 60) + ' 分钟前';
  if (sec < 86400) return Math.floor(sec / 3600) + ' 小时前';
  return Math.floor(sec / 86400) + ' 天前';
}
function identity(el, r, subtitle) {
  const title = item('span','caption');
  title.append(item('b','',r.name),item('small','',subtitle));
  el.append(graphic(r.state,true),title,item('span','badge',states[r.state][0]));
}
function render() {
  const demo = source === 'demo';
  const now = demo ? demoTime : Date.now();
  const list = rows.map(r=>({...r,name:aliases.get(r.id)||r.name,...classify(r.events,now)}));
  list.sort(AgentBell.compare);
  $('ring').hidden = !demo;
  alerts.update(list,now,source,demo || loadedOnce);
  const count = k => list.filter(x=>x.state===k).length;
  const n=count('wait'), u=count('verify');
  $('mode').textContent = demo ? '演示模式　/　模拟信号' : source === 'live' ? '本地跟踪　/　每 3 秒复查' : '文件快照　/　重新选择以更新';
  $('reset').textContent = demo ? '重置演示' : '断开并返回演示';
  $('headline').textContent = !rows.length?'没有可识别的会话':n?n+' 个会话在等你回应':u?u+' 个授权结果待核实':'暂无明确的交互请求';
  $('desc').textContent=rows.length?'共 '+rows.length+' 个会话，'+u+' 个待核实，'+count('failed')+' 个异常，'+count('busy')+' 个执行中。':'请选择 AgentBell 信号文件或 Codex 日志。';
  $('stats').replaceChildren();
  for(const k of keys){
    const btn = item('button','card '+k+(filter===k?' active':''));
    btn.setAttribute('aria-pressed',String(filter===k));
    btn.append(graphic(k),item('span','',states[k][0]),item('b','',count(k)));
    btn.onclick=()=>{filter=filter===k?'':k;render()};
    $('stats').append(btn);
  }
  const shown = list.filter(r=>!filter || filter===r.state);
  $('listTitle').textContent = (filter?states[filter][0]:'全部会话')+' · '+shown.length;
  $('clear').disabled=!filter;
  const selected = shown.find(r=>r.id===focusId) || shown[0];
  focusId=selected?.id || '';
  $('sessions').replaceChildren();
  for(const r of shown) {
    const btn=item('button','row '+r.state+(r.id===focusId?' selected':''));
    btn.setAttribute('aria-pressed',String(r.id===focusId));
    identity(btn,r,(demo?r.topic:r.reason)+' · '+age(r.ts,now));
    btn.onclick=()=>{focusId=r.id;render();if(matchMedia('(max-width:880px)').matches)$('detail').scrollIntoView({block:'nearest'})};
    $('sessions').append(btn);
  }
  if (!selected) $('sessions').append(item('div','empty','这里暂无会话'));
  $('detail').hidden=!selected;
  $('detail').replaceChildren();
  if(!selected) return;
  const panel=$('detail'), r=selected;
  panel.className='panel detail '+r.state;
  const head=item('div','identity');
  identity(head,r,r.origin);
  const reason=item('div','reason',r.reason);
  reason.append(item('small','',states[r.state][1]));
  const flow=item('div','timeline');
  for(const e of r.history) {
    const event=item('div','event');
    event.append(item('span','',labels[e.kind]),item('code','',e.kind),item('time','',age(e.ts,now)));
    flow.append(event);
  }
  panel.append(head,reason,item('h3','','最近的信号'),flow);
  if (source==='live' && r.requests) {
    if (r.muted) panel.append(item('p','note',r.muted+'，原请求保持不变。'));
    const actions=item('div','remind');
    for(const [name,later] of [['1 分钟后提醒',true],['本次忽略',false]]) {
      const button=item('button','btn',name);
      button.onclick=()=>alerts.mute(r,later);
      actions.append(button);
    }
    panel.append(actions);
  }
  if (!demo) {
    const rename=item('button','btn','设置备注名 · 仅本页');
    rename.onclick=()=>{
      const name=window.prompt('会话备注名（留空恢复原名）', aliases.get(r.id)||'');
      if(name===null)return;
      aliases.set(r.id,name.trim().slice(0,50));
      render();
    };
    panel.append(rename);
  }
  if (demo) {
    const next = r.steps[0], btn=item('button','btn',next?('模拟'+({PostToolUse:'工具返回',Stop:'主任务结束',SubagentStop:'子任务结束',PostCompact:'压缩结束',UserPromptSubmit:'新任务开始'})[next.kind]+'　→'):r.id==='preview'?'移除本次模拟':'重新演示这个会话');
    btn.onclick=()=>{
      const original = rows.find(x=>x.id===r.id);
      if (next) {
        original.events.push({...original.steps.shift(),ts:demoTime});
        original.topic=labels[next.kind];
      } else if (r.id==='preview') {
        rows=rows.filter(x=>x.id!=='preview');
        focusId='';
      } else Object.assign(original,makeDemo(Number(r.id)));
      filter='';render();
    };
    panel.append(btn);
  }
}
function makeDemo(i){
  const names=['结算接口重构','订单回归测试','整理接口文档','修复搜索排序','本地索引更新'];
  const topics=['请求运行构建命令','主任务返回，子任务还在执行','正在压缩上下文','本轮已结束','长时间未收到新信号'];
  const moves=[
    [{kind:'PostToolUse',tool:'build'},{kind:'Stop'}],
    [{kind:'SubagentStop',agent:'test'}],
    [{kind:'PostCompact'},{kind:'Stop'}],
    [{kind:'UserPromptSubmit'},{kind:'Stop'}],
    [{kind:'PostToolUse'},{kind:'Stop'}]
  ];
  return {id:String(i),origin:'Codex · 模拟会话 0'+(i+1),name:names[i],topic:topics[i],events:scenarios[i].events.slice(),steps:moves[i]};
}
function notice(s){$('notice').textContent=s;$('notice').hidden=!s}
function reset(){
  connectAlerts();
  version++;lastView='';aliases.clear();handles=[];filter='';focusId='';source='demo';rows=[0,1,2,3,4].map(makeDemo);
  notice('');render();
}
async function refresh() {
  const gen=version;
  if (!handles.length || reading===gen) return;
  reading=gen;
  const loaded=[], messages=new Set();
  let readable = false;
  try {
    for(const [i,h] of handles.entries()) {
      if (gen!==version) return;
      try {
        const file=h.getFile?await h.getFile():h;
        const offset=Math.max(0,file.size-2*1024*1024);
        let raw=await file.slice(offset).text();
        if(offset){
          messages.add('只分析文件末尾 2 MiB，较早的事件可能缺失。');
          const br=raw.indexOf('\n');
          raw=br<0?'':raw.slice(br+1);
        }
        const {groups,skipped,partial}=parse(raw);
        readable=true;
        if(!groups.size) messages.add('文件 '+(i+1)+' 暂无可识别的状态事件。');
        if(skipped || partial) messages.add('遇到损坏或未写完的记录，以下状态仅供参考。');
        for(const [key,events] of groups) {
          const rollout=key==='rollout';
          if(rollout) messages.add('普通 Codex 日志缺少授权事件，仅供查看轮次进度。');
          const id=i+'-'+key;
          const label=events.at(-1)?.label || '会话';
          loaded.push({id,events,hook:!rollout,name:rollout?file.name:label+' · '+key.split(':').pop().slice(0,8),
            origin:(rollout?'Codex 日志':'AgentBell Hook')+' · 文件 '+(i+1)});
        }
      } catch { messages.add('文件 '+(i+1)+' 读取失败，请重新选择。'); }
    }
    if(gen===version){
      rows=loaded;
      loadedOnce ||= readable;
      notice([...messages].join(' '));
      // Avoid redrawing an unchanged dashboard on every file poll.
      const fingerprint=JSON.stringify(rows.map(r=>{
        const x=classify(r.events);
        return [r.id,r.name,x.state,x.requests,x.reason,age(x.ts,Date.now()),x.history.map(e=>[e.kind,e.ts])];
      }));
      if (fingerprint!==lastView || alerts.due()) {lastView=fingerprint;render()}
    }
  } finally {if(reading===gen)reading=false}
}
function attach(items, live) {
  if (!items.length) return;
  if(items.length>8){notice('一次最多选择 8 个文件。已保留当前看板。');return}
  connectAlerts();
  version++;lastView='';aliases.clear();handles=items;source=live?'live':'snapshot';filter='';focusId='';rows=[];
  notice('正在读取本地文件…');render();refresh();
}
async function pick(){
  $('help').close();
  if(window.showOpenFilePicker){
    try {
      const files=await window.showOpenFilePicker({multiple:true,types:[{description:'JSON Lines',accept:{'application/json':['.jsonl','.ndjson']}}]});
      attach(files,true);return;
    } catch(e) {if(e.name==='AbortError')return}
  }
  $('files').value='';$('files').click();
}
function lab(){
  const scores=[0,0];
  const head=item('div','benchrow');
  for(const name of ['模拟场景','预期','只看末条','AgentBell'])head.append(item('span','',name));
  $('bench').append(head);
  for(const [index,c] of scenarios.entries()){
    const row=item('button','benchrow'), result=classify(c.events,demoTime);
    const steps=item('div','steps',c.events.map(e=>labels[e.kind]+(e.tool||e.agent?' ['+(e.tool||e.agent)+']':'')+'（'+age(e.ts,demoTime)+'）').join(' → ')+'。判定依据为「'+result.reason+'」。');
    steps.hidden=true;
    row.append(item('span','','＋ '+c.title),item('span','',states[c.expected][0]));
    [baseline(c.events),result.state].forEach((k,i)=>{
      const ok=k===c.expected;
      scores[i]+=Number(ok);
      row.append(item('span',ok?'pass':'fail',states[k][0]+(ok?' ✓':' ×')));
    });
    row.setAttribute('aria-expanded','false');
    row.onclick=()=>{steps.hidden=!steps.hidden;row.setAttribute('aria-expanded',String(!steps.hidden));row.firstChild.textContent=(steps.hidden?'＋ ':'− ')+scenarios[index].title};
    $('bench').append(row,steps);
  }
  scores.forEach((n,i)=>{
    const box=item('div','score',i?'AgentBell · 跟踪上下文':'基线 · 只看最后一条');
    box.append(item('b','',n+' / '+scenarios.length));$('scores').append(box);
  });
}
function tab(showLab) {
  $('board').hidden=showLab;$('lab').hidden=!showLab;
  $('labNav').classList.toggle('on',showLab);$('boardNav').classList.toggle('on',!showLab);
}
$('boardNav').onclick=()=>tab(false);
$('labNav').onclick=()=>tab(true);
$('files').onchange=e=>attach([...e.target.files],false);
$('guide').onclick=()=>$('help').showModal();
$('close').onclick=()=>$('help').close();
$('choose').onclick=()=>{tab(false);pick()};
$('connect').onclick=pick;
$('reset').onclick=reset;
$('clear').onclick=()=>{filter='';render()};
$('ring').onclick=()=>{
  if (source!=='demo') return;
  // Give each trial its own ID even though the demo clock is frozen.
  const turn=String(++demoRound);
  rows=rows.filter(x=>x.id!=='preview');
  rows.push({id:'preview',name:'发布前检查',origin:'Claude Code · 模拟提醒',topic:'请求运行检查命令',
    events:[{kind:'UserPromptSubmit',turn,ts:demoTime-18000},
            {kind:'PreToolUse',turn,tool:'check',ts:demoTime-8000},
            {kind:'PermissionPrompt',turn,tool:'check',ts:demoTime}],
    steps:[{kind:'PostToolUse',tool:'check',turn},{kind:'Stop',turn}]});
  render();
};
let demoRound=0;
setInterval(()=>{if(source==='live')refresh()},3000);
document.addEventListener('visibilitychange',()=>{if(source==='live'&&!document.hidden)refresh()});
lab();reset();
