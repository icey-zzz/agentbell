'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {classify, baseline, parse, hooks} = require('./engine.js');
const {project} = require('./hook.cjs');
const cases = require('./cases.js');
const now = 1_800_000_000_000;
for (const c of cases) test(c.title,()=>assert.equal(classify(c.events,now).state,c.expected));
console.log('Last-event baseline:',cases.filter(c=>baseline(c.events)===c.expected).length,'/',cases.length);

const native = (type,turn_id='1')=>JSON.stringify({
  timestamp:new Date(now).toISOString(),type:'event_msg',payload:{type,turn_id}
});
const read = lines=>parse(lines.join('\n')).groups.get('rollout')||[];

test('Raw log text and quoted event names do not cause false alerts',()=>{
  const events=read([native('task_started'),JSON.stringify({
    type:'response_item',payload:{type:'message',content:'PermissionRequest. Stop. private text'}
  })]);
  assert.equal(classify(events,now).state,'busy');
  assert.doesNotMatch(JSON.stringify(events),/private text/);
});
test('Ignore a late finish for an older turn',()=>{
  const ev=read([native('turn_started','1'),native('task_started','2'),native('turn_complete','1')]);
  assert.equal(classify(ev,now).state,'busy');
});
test('Interrupted and finished turns close even when statistics follow',()=>{
  for(const k of ['turn_aborted','task_complete','turn_complete']){
    const ev=read([native('turn_started'),native(k),native('token_count')]);
    assert.equal(classify(ev,now).state,k==='turn_aborted'?'interrupted':'done');
  }
});
test('Truncated record is retried by the next read, garbage lines are counted',()=>{
  const delayed=native('task_complete');
  const data='bad\n'+native('task_started')+'\n'+delayed.slice(0,-1);
  const r=parse(data);
  assert.equal(r.partial,true);assert.equal(r.skipped,1);
  assert.equal(classify(r.groups.get('rollout'),now).state,'busy');
  assert.equal(classify(parse(data+'}').groups.get('rollout'),now).state,'done');
});
test('Unsupported and absent data never imply success',()=>{
  assert.equal(classify([],now).state,'unknown');
  assert.equal(classify(read([native('token_count')]),now).state,'unknown');
  assert.equal(parse('null\n{}\n42\n[1]').groups.size,0);
  assert.equal(classify([{kind:'Stop',ts:now+31000}],now).state,'unknown');
});
test('Multiple concurrent requests are cleared independently',()=>{
  const e=[{kind:'PermissionRequest',tool:'a'},{kind:'PermissionRequest',tool:'b'},
    {kind:'PostToolUse',tool:'b'}].map(x=>({...x,ts:now}));
  assert.equal(classify(e,now).state,'verify');
  assert.equal(classify([...e,{kind:'PostToolUse',tool:'a',ts:now}],now).state,'busy');
});
test('A new turn discards an old unanswered request',()=>{
  const e=[{kind:'PermissionRequest',tool:'a',turn:'1',ts:now-800},
           {kind:'UserPromptSubmit',turn:'2',ts:now}];
  assert.equal(classify(e,now).state,'busy');
});
test('Hook output is pseudonymous, ignores unsupported hooks and isolates sessions',()=>{
  const input={hook_event_name:'PermissionRequest',session_id:'private-session',turn_id:'private-turn',
    cwd:'private-dir',agent_id:'private-agent',tool_name:'private-name',tool_input:{command:'private-command'},prompt:'private-prompt'};
  const a=project(input,now), b=project({...input,session_id:'second',hook_event_name:'Stop'},now);
  assert.equal(project({}),null);
  assert.equal(project({...input,hook_event_name:'Unrecognized'}),null);
  assert.doesNotMatch(JSON.stringify(a),/private/);
  const sessions=parse([a,b].map(x=>JSON.stringify(x)).join('\n')).groups;
  assert.equal(sessions.size,2);
  assert.equal(classify(sessions.get('codex:'+a.session),now).state,'verify');
  assert.equal(classify(sessions.get('codex:'+b.session),now).state,'done');
});
test('Collector accepts stdin, never returns a decision, writes a reloadable local feed',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'agentbell-test-'));
  const file=path.join(dir,'.agentbell','signals.jsonl');
  const run=(args,input)=>spawnSync(process.execPath,[path.join(__dirname,'hook.cjs'),...args],
    {env:{...process.env,HOME:dir},encoding:'utf8',input});
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const config=JSON.parse(run(['--config'],'').stdout);
  assert.deepEqual(Object.keys(config.hooks),hooks);
  assert.equal(fs.existsSync(file),false);
  for(const [kind,expected] of [['UserPromptSubmit','busy'],['PermissionRequest','verify'],['PostToolUse','busy'],['Stop','done']]){
    const r=run([],JSON.stringify({hook_event_name:kind,session_id:'secretid',tool_name:'Bash',tool_input:{command:'never-log-this'}}));
    assert.equal(r.status,0);assert.equal(r.stdout,'');assert.equal(r.stderr,'');
    const data=fs.readFileSync(file,'utf8');
    assert.doesNotMatch(data,/secretid|Bash|never-log-this/);
    assert.equal(classify([...parse(data).groups.values()][0]).state,expected);
  }
  assert.equal(fs.statSync(file).mode & 0o077,0);
});

const {Inbox} = require('./engine.js');
const request = (ts,tool='build') => ({kind:'PermissionPrompt',ts,tool});
function row(id,events,at=now) { return {id,...classify(events,at)}; }

test('Old requests stay visible but never trigger on first load or rescan',()=>{
  const inbox = new Inbox();
  const old = row('a',[request(now-5000)]);
  assert.equal(old.state,'wait');
  assert.deepEqual(inbox.update([old],now),[]);
  assert.deepEqual(inbox.update([old],now+1),[]);
  assert.equal(inbox.unread.size,0);
});
test('A new request sends once, even across temporary read errors and dismissal',()=>{
  const inbox = new Inbox();
  inbox.update([],now);
  const a = row('a',[request(now)]);
  assert.deepEqual(inbox.update([a],now),['a']);
  assert.deepEqual(inbox.update([a],now+1),[]);
  inbox.unread.delete('a');
  inbox.update([],now+2);
  assert.deepEqual(inbox.update([a],now+3),[]);
  assert.equal(inbox.unread.size,0);
});
test('Distinct sessions remain independent and tool completion retracts one alert',()=>{
  const inbox = new Inbox();
  inbox.update([],now);
  const first=[request(now)];
  const b=row('b',first);
  assert.deepEqual(inbox.update([row('a',first),b],now),['a','b']);
  const done=row('a',[...first,{kind:'PostToolUse',ts:now,tool:'build'}]);
  inbox.update([done,b],now);
  assert.deepEqual([...inbox.unread.keys()],['b']);
  inbox.update([row('b',first,now+120001)],now+120001);
  assert.equal(inbox.unread.size,0);
});
test('An expired request does not hide a fresh one in the same session',()=>{
  const inbox = new Inbox();
  inbox.update([],now);
  const events = [request(now-130000),request(now-1600,'search'),request(now-400,'test')];
  const a = row('a',events);
  assert.equal(a.state,'wait');
  assert.equal(a.requests.length,2);
  assert.equal(a.ts,now-1600);
  assert.deepEqual(inbox.update([a],now),['a']);
  assert.deepEqual(inbox.update([a],now+1),[]);
  assert.equal(inbox.unread.size,1);
  events.push({kind:'PostToolUse',ts:now+1,tool:'test'});
  inbox.update([row('a',events,now+2)],now+2);
  assert.equal(inbox.unread.size,1);
  events.push({kind:'PostToolUse',ts:now+3,tool:'search'});
  inbox.update([row('a',events,now+4)],now+4);
  assert.equal(inbox.unread.size,0);
});
test('No alert for already resolved requests between two observations',()=>{
  const inbox = new Inbox();
  inbox.update([],now);
  assert.deepEqual(inbox.update([row('a',[request(now),{kind:'Stop',ts:now}])],now),[]);
  assert.equal(inbox.unread.size,0);
});

test('A notice explains the first read and the actual channel for each outstanding request',()=>{
  const inbox=new Inbox();
  const first=request(now-1000,'first'), second=request(now,'second');
  const initial=row('a',[first]), both=row('a',[first,second]);
  assert.deepEqual(inbox.update([initial],now),[]);
  assert.match(inbox.explain(initial,now),/首次读取/);
  assert.deepEqual(inbox.update([both],now),['a']);
  const correct=inbox.record('a','system');
  assert.deepEqual(inbox.update([both],now+1),[]);
  assert.match(inbox.explain(both,now+1),/已请求系统通知.*无法确认/);
  assert.match(inbox.explain(both,now+1,'readOnly'),/只读.*返回本地信号/);
  const left=row('a',[first,second,{kind:'PostToolUse',ts:now,tool:'second'}]);
  assert.deepEqual(inbox.update([left],now+2),[]);
  correct('systemError');
  assert.match(inbox.explain(left,now+2),/首次读取/);
  assert.equal(inbox.unread.size,0);
});
test('Only matching results retract a prompt, and the next turn starts clean',()=>{
  const box=new Inbox();
  const pending={kind:'PermissionRequest',ts:now,call:'x'};
  const result={kind:'PostToolUse',ts:now,call:'x'};
  const reason=(...events)=>box.explain(row('session',[pending,...events]),now);
  assert.match(reason({...result,call:'other'}),/仅收到授权请求/);
  assert.match(reason(result),/对应的结果/);
  assert.doesNotMatch(reason(result,{kind:'UserPromptSubmit',ts:now}),/对应的结果/);
  assert.doesNotMatch(reason(result,request(now),{kind:'Stop',ts:now}),/对应的结果/);
  const prompt=request(now);
  assert.match(box.explain(row('a',[prompt],now+120001),now+120001),/超过 2 分钟/);
  assert.match(box.explain(row('a',[{...prompt,call:'1'},{...prompt,call:'2'},
    {kind:'PostToolUse',ts:now,tool:'build'}]),now),/并发/);
});
test('A snooze and a new prompt in the same poll retain separate explanations',()=>{
  const box=new Inbox();
  const a=request(now,'a'),b=request(now+60000,'b');
  const first=row('s',[a]);
  box.update([first],now);
  box.mute(first,now,true);
  assert.match(box.explain(first,now),/稍后提醒/);
  const both=row('s',[a,b],now+60000);
  assert.deepEqual(box.update([both],now+60000),['s']);
  box.record('s','island');
  for(const [tool,expected] of [['b',true],['a',false]]) {
    const one=row('s',[a,b,{kind:'PostToolUse',tool,ts:now+60001}],now+60001);
    assert.equal(box.explain(one,now+60001).includes('稍后提醒到期'),expected);
  }
  box.mute(first,now+60002);
  const mixed=row('s',[a,{...b,kind:'PermissionRequest'}],now+60002);
  assert.match(box.explain(mixed,now+60002),/静音.*待核实/);
  assert.match(box.explain(first,now+60002),/忽略/);
});
test('A notification outcome is local, bounded, and uses only fixed labels',()=>{
  const box=new Inbox();
  const a=row('private-session',[request(now,'private-tool')]);
  box.update([],now);
  box.update([a],now);
  for(const [code,expected] of [['islandOff',/未开启灵动岛/],['settings',/设置/],['viewing',/正在查看/],
    ['systemOff',/未开启系统/],['systemError',/调用失败/],['island',/已展开/]]) {
    box.record(a.id,code);
    assert.match(box.explain(a,now),expected);
  }
  box.record(a.id,'private-value');
  assert.doesNotMatch(box.explain(a,now),/private/);
  box.update([],now+86400001);
  assert.equal(box.seen.size,0);
  assert.equal(box.fresh.size,0);
  const restarted=new Inbox();
  restarted.update([a],now);
  assert.match(restarted.explain(a,now),/首次读取/);
});
test('Only explicit, validated project labels reach the dashboard',()=>{
  const raw={hook_event_name:'PermissionRequest',session_id:'id',cwd:'/Users/someone/private-project',label:'untrusted'};
  const {displayName}=require('./adapters.cjs');
  assert.equal(displayName(raw,{}),'');
  assert.equal(displayName(raw,{label:'订单服务'}),'订单服务');
  assert.equal(displayName(raw,{label:'/Users/person'}),'');
  assert.equal(displayName(raw,{label:'a'.repeat(33)}),'');
  assert.equal(displayName(raw,{project:true}),'private-project');
  assert.equal(project(raw,now).label,undefined);
  const e={...project(raw,now),agentbell:1,label:'项目 One'};
  const readLabel=v=>parse(JSON.stringify(v)).groups.get('codex:'+e.session)[0].label;
  assert.equal(readLabel(e),'项目 One');
  assert.equal(readLabel({...e,label:'<img>'}),undefined);
  const r=spawnSync(process.execPath,[path.join(__dirname,'hook.cjs'),'--config','--label','订单服务'],{encoding:'utf8'});
  assert.match(JSON.parse(r.stdout).hooks.PermissionRequest[0].hooks[0].command,/--label.*订单服务/);
});

const menu = require('./menu-model.js');
test('Menu demo completes a full permission cycle with no replay at baseline',()=>{
  const inbox=new Inbox();
  const snapshots=[0,1,2,3].map(i=>menu.snapshot(menu.example(i),menu.demoTime,inbox));
  assert.deepEqual(snapshots.map(x=>x.title),['3','4','3','3']);
  assert.deepEqual(snapshots.map(x=>x.added),[[],['check'],[],[]]);
  assert.equal(snapshots[3].counts.done,2);
  assert.equal(snapshots[0].rows[0].state,'wait');
});
test('The native feed and manually opened logs never impersonate each other',()=>{
  const signal={...project({session_id:'abc',hook_event_name:'PermissionRequest'},now),agentbell:1,label:'项目 A'};
  const raw=[JSON.stringify(signal),native('turn_started')].join('\n');
  const feed=menu.decode(raw);
  assert.equal(feed.sessions.length,1);
  assert.equal(feed.sessions[0].name,'项目 A · '+signal.session.slice(0,8));
  const picked=menu.combineLogs([menu.decode(raw,false,'日志 1'),menu.decode(native('turn_complete'),false,'日志 2')]);
  const view=menu.snapshot(picked,now,new Inbox());
  assert.deepEqual(view.counts,{wait:0,verify:0,failed:0,busy:1,interrupted:0,unknown:0,done:1});
  assert.equal(view.title,'');
});
test('Counts and priority survive the twelve visible row limit',()=>{
  const log=[];
  for(let i=0;i<14;i++){
    log.push(project({session_id:'s'+i,hook_event_name:'UserPromptSubmit'},now));
  }
  log.push(project({session_id:'help',hook_event_name:'PermissionRequest'},now-2000));
  log.push(project({session_id:'ancient',hook_event_name:'Stop'},now-86400001));
  const view=menu.snapshot(menu.decode(log.map(r=>JSON.stringify(r)).join('\n')),now,new Inbox());
  assert.equal(view.hidden,3);
  assert.equal(view.all.length,15);
  assert.equal(view.rows.length,12);
  assert.equal(view.rows[0].state,'verify');
  assert.equal(view.counts.busy,14);
  assert.equal(view.counts.done,0);
});
test('Time alone changes the status of a cached pending request',()=>{
  const feed=menu.decode(JSON.stringify(project({session_id:'test',hook_event_name:'PermissionRequest'},now)));
  const inbox=new Inbox();
  assert.equal(menu.snapshot(feed,now,inbox).counts.verify,1);
  assert.equal(menu.snapshot(feed,now+120001,inbox).counts.verify,1);
  assert.equal(menu.snapshot(feed,now+86400001,inbox).counts.verify,0);
});
test('A damaged log cannot hide healthy ones or disclose raw contents',()=>{
  const damaged=menu.decode('bad\n{"contents":"private message"',true,'日志 1');
  const good=menu.decode(native('turn_started'),false,'日志 2');
  const view=menu.snapshot(menu.combineLogs([damaged,good]),now,new Inbox());
  assert.equal(view.rows.length,1);
  assert.equal(view.counts.busy,1);
  assert.match(view.note,/1 个文件读取受限/);
  assert.doesNotMatch(JSON.stringify(view),/private message/);
});
