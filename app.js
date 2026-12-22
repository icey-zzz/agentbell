'use strict';
const $ = id => document.getElementById(id);
const {parse, classify, labels, baseline} = AgentBell;
const demoTime = 1_800_000_000_000;
const states = {
  wait: ['等待处理','回到原窗口核实是否需要你确认。看板只观察，不会代你操作。','M5 17h14l-2-4V9a5 5 0 0 0-10 0v4zM10 20h4'],
  verify: ['待核实','系统可能自动处理。请查看原窗口，确认是否需要你。','M12 3a9 9 0 1 0 .01 0M9 9a3 3 0 1 1 4 3l-1 2m0 3h.01'],
  failed: ['执行异常','工具失败后仍可能继续执行，详情以原窗口为准。','M12 3L2 21h20zM12 9v5m0 3h.01'],
  busy: ['执行中','最近观察到活动，等待下一个信号。','M2 12h5l3-8 4 16 3-8h5'],
  interrupted: ['已中断','中断不会计入待办，也不会触发完成提醒。','M12 3a9 9 0 1 0 .01 0M9 9h6v6H9z'],
  done: ['本轮结束','结束信号只说明本轮停止，无法证明任务成功。','M5 12l5 5L20 7'],
  unknown: ['状态未知','可能在长时间运行，也可能已经离线。请检查原窗口。','M12 3a9 9 0 1 0 .01 0M12 7v5l3 2']
};
const keys = AgentBell.priority;
const aliases = new Map();
const prefs=AgentBell.listPreferences();
let sessions,expanded=false;
let alerts, loadedOnce = false;
function connectAlerts() {
  alerts?.dispose();
  sessions=new AgentBell.SessionList();
  expanded=false;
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
let activeOnly=true;
const item = (tag, cls, value) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (value !== undefined) el.textContent = value;
  return el;
};
function graphic(state) {
  const wrap=item('span','icon');
  wrap.setAttribute('aria-hidden','true');
  wrap.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+states[state][2]+'"/></svg>';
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
  const agent=r.source||'codex';
  const {icon:logo,mark:symbol}=AgentBell.providers[agent];
  const provider=AgentBell.sourceName(agent,r.events?.at(-1));
  const mark=item('span','provider '+agent);
  const icon=item('img');
  icon.alt='';
  icon.addEventListener('error',()=>{mark.textContent=symbol;},{once:true});
  icon.src='icons/'+(logo||agent)+'.png';
  mark.append(icon);
  mark.setAttribute('aria-hidden','true');
  const caption=item('b','',r.name);
  caption.title=r.name;
  const line=item('small','',provider+(r.short?'  ·  '+r.short:'')+'  /  '+subtitle);
  line.title=line.textContent;
  title.append(caption,line);
  const status=r.unread?(r.state==='done'?'已完成 · 未读':'异常 · 未读'):states[r.state][0];
  el.append(mark,title,item('span','badge',status));
}
function render() {
  const demo = source === 'demo';
  const now = demo ? demoTime : Date.now();
  const list=rows.map(r=>({...r,name:aliases.get(r.id)||r.name,...classify(r.events,now)}))
    .filter(r=>(!demo && !r.hook) || sessions.include(r,now,prefs));
  list.sort(AgentBell.compare);
  $('ring').hidden = !demo;
  alerts.update(list,now,source,demo || loadedOnce);
  const count = k => list.filter(x=>x.state===k).length;
  const n=count('wait'), u=count('verify');
  $('mode').textContent = demo ? '演示模式　/　模拟信号' : source === 'live' ? '本地跟踪　/　每 3 秒复查' : '文件快照　/　重新选择以更新';
  $('reset').textContent = demo ? '重置演示' : '断开并返回演示';
  const unread=list.filter(r=>r.unread && r.state==='done').length;
  $('headline').textContent = !list.length?(rows.length?'暂时没有新任务':'没有可识别的会话'):
    n?n+' 个会话在等你回应':u?u+' 个授权结果待核实':unread?unread+' 个结果未读':'暂无明确的交互请求';
  $('desc').textContent=list.length?'共 '+list.length+' 个会话，'+u+' 个待核实，'+count('failed')+' 个异常，'+count('busy')+' 个执行中，'+unread+' 个完成未读。':
    rows.length?'有新进度时，会话会重新出现。':'请选择 AgentBell 信号文件或 Codex 日志。';
  $('stats').replaceChildren();
  for(const k of keys){
    const btn = item('button','card '+k+(filter===k?' active':''));
    btn.setAttribute('aria-pressed',String(filter===k));
    btn.append(graphic(k),item('span','',states[k][0]),item('b','',count(k)));
    btn.onclick=()=>{filter=filter===k?'':k;expanded=false;render()};
    $('stats').append(btn);
  }
  // The status cards always search the entire source, even from Active.
  const active=list.filter(r=>AgentBell.isActive(r,now));
  const shown=filter?list.filter(r=>filter===r.state):activeOnly?active:list;
  $('listTitle').textContent = (filter?states[filter][0]:activeOnly?'活跃会话':'全部会话')+' · '+shown.length;
  $('clear').textContent = filter || activeOnly?'显示全部 · '+list.length:'只看活跃 · '+active.length;
  $('clear').disabled=!list.length && !filter;
  const visible=expanded?shown:shown.slice(0,prefs.limit);
  const selected = visible.find(r=>r.id===focusId) || visible[0];
  focusId=selected?.id || '';
  $('sessions').replaceChildren();
  for(const r of visible) {
    const btn=item('button','row '+r.state+(r.id===focusId?' selected':''));
    btn.setAttribute('aria-pressed',String(r.id===focusId));
    identity(btn,r,(r.muted?r.muted+' · ':'')+age(r.ts,now));
    btn.onclick=()=>{focusId=r.id;render();if(matchMedia('(max-width:880px)').matches)$('detail').scrollIntoView({block:'nearest'})};
    $('sessions').append(btn);
  }
  if(shown.length>prefs.limit) {
    const more=item('button','btn',expanded?'收起列表':'展开其余 '+(shown.length-prefs.limit)+' 条');
    more.setAttribute('aria-expanded',String(expanded));
    more.onclick=()=>{expanded=!expanded;render()};
    $('sessions').append(more);
  }
  if (!selected) $('sessions').append(item('div','empty',!filter && activeOnly && list.length?
    '暂时没有活跃会话，点「显示全部」查看其余会话。':'这里暂无会话'));
  $('detail').hidden=!selected;
  $('detail').replaceChildren();
  if(!selected) return;
  const panel=$('detail'), r=selected;
  panel.className='panel detail '+r.state;
  const head=item('div','identity');
  identity(head,r,age(r.ts,now));
  const reason=item('div','reason',r.reason);
  reason.append(item('small','',states[r.state][1]));
  const reminder=item('div','alertReason');
  const title=item('b');
  title.append(graphic('wait'),'提醒');
  reminder.append(title,item('span','',alerts.explain(r,now,source)));
  reason.append(reminder);
  const flow=item('div','timeline');
  for(const e of r.history) {
    const event=item('div','event');
    event.append(item('span','',labels[e.kind]),item('code','',e.kind),item('time','',age(e.ts,now)));
    flow.append(event);
  }
  panel.append(head,reason);
  if(!demo && r.hook) panel.append(item('p','localHint','使用 Mac 菜单栏的「回到会话」定位。网页没有本机窗口权限。'));
  panel.append(item('h3','','最近的信号'),flow);
  if(r.closable && !r.reminder && !r.muted) {
    const close=item('button','btn',r.unread?'标为已读并收起':'归档本次记录');
    close.onclick=()=>{sessions.mark(r);render()};
    panel.append(close);
  }
  if (source==='live' && r.hook && r.requests) {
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
    const next = r.steps[0], btn=item('button','btn',next?('模拟'+({PostToolUse:'工具返回',Stop:'主任务结束',SubagentStop:'子任务结束',PostCompact:'压缩结束',UserPromptSubmit:'新任务开始',task_started:'开始新一轮',task_complete:'本轮结束'})[next.kind]+'　→'):r.id==='preview'?'移除本次模拟':'重新演示这个会话');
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
function makeDemo(i, row=scenarios.demo()[i]) {
  return {...row,origin:'跨 Agent 演示 · 模拟会话'};
}
function notice(s){$('notice').textContent=s;$('notice').hidden=!s}
function reset(){
  connectAlerts();
  activeOnly=true;
  version++;lastView='';aliases.clear();handles=[];filter='';focusId='';source='demo';rows=scenarios.demo().map((row,i)=>makeDemo(i,row));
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
        if(AgentBell.childHeader(offset ? await file.slice(0,128*1024).text() : raw)) {
          readable=true;
          continue;
        }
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
          if(events.some(e=>e.child)) continue;
          const rollout=key==='rollout';
          if(rollout) messages.add('普通 Codex 日志缺少授权事件，仅供查看轮次进度。');
          const id=i+'-'+key;
          const label=events.at(-1)?.label || '会话';
          loaded.push({id,events,hook:!rollout,source:events[0].source||'codex',short:rollout?'':key.split(':').pop().slice(0,8),name:rollout?file.name:label,
            origin:(rollout?'Codex 日志':'AgentBell Hook')+' · 文件 '+(i+1)});
        }
      } catch { messages.add('文件 '+(i+1)+' 读取失败，请重新选择。'); }
    }
    if(gen===version){
      // Keep explicitly chosen rollout files visible, even after completion.
      if(!loadedOnce && readable) activeOnly=!loaded.some(r=>!r.hook);
      rows=loaded;
      loadedOnce ||= readable;
      notice([...messages].join(' '));
      // Avoid redrawing an unchanged dashboard on every file poll.
      const now=Date.now();
      const fingerprint=JSON.stringify(rows.map(r=>{
        const x=classify(r.events,now);
        return [r.id,r.name,x.state,x.requests,!r.hook || sessions.include({...x,id:r.id},now,prefs),
          x.reason,x.settled,age(x.ts,now),x.history.map(e=>[e.kind,e.ts])];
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
  $('scenarioCount').textContent=scenarios.length;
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
$('clear').onclick=()=>{activeOnly=!filter && !activeOnly;filter='';expanded=false;render()};
$('ring').onclick=()=>{
  if (source!=='demo') return;
  // Give each trial its own ID even though the demo clock is frozen.
  const turn=String(++demoRound);
  rows=rows.filter(x=>x.id!=='preview');
  rows.push({id:'preview',source:'claude',short:'7c9140',name:'发布前检查',origin:'Claude Code · 模拟提醒',topic:'请求运行检查命令',
    events:[{kind:'UserPromptSubmit',turn,ts:demoTime-18000},
            {kind:'PreToolUse',turn,tool:'check',ts:demoTime-8000},
            {kind:'PermissionPrompt',turn,tool:'check',ts:demoTime}],
    steps:[{kind:'PostToolUse',tool:'check',turn},{kind:'Stop',turn}]});
  render();
};
let demoRound=0;
setInterval(()=>{if(source==='live')refresh()},3000);
document.addEventListener('visibilitychange',()=>{if(source==='live'&&!document.hidden)refresh()});
function trials() {
  const runs=[];
  const renderComparison=()=>{
    const message=$('comparison');
    if(!runs.every(r=>r.seconds!==null && r.inputs.every(input=>input.value!=='' && input.validity.valid))) {
      message.textContent='两轮计时和三个计数都记录后显示差异。数据仅在本页保留。';
      return;
    }
    const diff=(a,b)=>a===b?'持平':(a>b?'减少 ':'增加 ')+Number(Math.abs(a-b).toFixed(1));
    const [manual,bell]=runs;
    message.textContent='本组使用 AgentBell 后，耗时（秒）'+diff(manual.seconds,bell.seconds)+
      manual.inputs.map((x,i)=>'，'+x.placeholder+diff(x.valueAsNumber,bell.inputs[i].valueAsNumber)).join('')+'。';
  };
  for(const title of ['逐窗查找','使用 AgentBell']) {
    const row=item('div','trial'),btn=item('button','btn','开始计时'),time=item('output','','—');
    const record={seconds:null,inputs:[],btn};
    runs.push(record);
    let start,timer;
    btn.onclick=()=>{
      if(start===undefined) {
        start=performance.now();
        record.seconds=null;
        record.inputs.forEach(x=>{x.value=''});
        time.textContent='0.0 s';
        timer=setInterval(()=>{time.textContent=((performance.now()-start)/1000).toFixed(1)+' s'},200);
        btn.textContent='停止计时';
      } else {
        clearInterval(timer);
        record.seconds=Number(((performance.now()-start)/1000).toFixed(1));
        time.textContent=record.seconds.toFixed(1)+' s';
        start=undefined;
        btn.textContent='重新测量';
      }
      for(const r of runs) if(r!==record) r.btn.disabled=start!==undefined;
      renderComparison();
    };
    row.append(item('b','',title),btn,time);
    for (const name of ['切换次数','误报','漏报']) {
      const input=item('input');
      input.type='number';input.min='0';input.step='1';input.placeholder=name;
      input.setAttribute('aria-label',title+' · '+name);
      input.oninput=renderComparison;
      record.inputs.push(input);
      row.append(input);
    }
    $('runs').append(row);
  }
}
lab();trials();reset();
