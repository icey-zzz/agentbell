'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createModel,validLink,position,badgeBitmap}=require('./model.cjs');
const {hash}=require('../adapters.cjs');
const id='claude:'+hash('demo');
const codex='codex:'+hash('demo');
const epoch=1_800_000_000_000;
const uuid='12345678-1234-4321-9abc-112233445566';
const uri='codex://threads/'+uuid;
function fixture() {
  let now=epoch,alerts=0;
  const logs={sessions:[],routes:new Map()};
  const signals={sessions:[]};
  const model=createModel({saved:{live:true},locale:'en',clock:()=>now,canOpen:()=>true,
    reader:{scan:()=>logs,resolve:(_,token)=>token==='bound'?uri:'https://example.org'},
    hooks:{scan:()=>signals},alert:()=>{ alerts++;return true; }});
  return {model,logs,signals,count:()=>alerts,advance:ms=>{now+=ms;}};
}
const event=(kind,dt=0,call='id')=>({kind,ts:epoch+dt,tool:'build',call});
function session(events,source='claude') {
  return {id:source==='codex'?codex:id,source,name:'会话 · '+hash('demo').slice(0,8),events};
}

test('Windows first launch demo does not touch disk sources or call desktop alerts',()=>{
  let touched=0;
  const scan=()=>{touched++;return {sessions:[]};};
  const model=createModel({locale:'zh-CN',reader:{scan},hooks:{scan},alert:scan});
  const first=model.refresh();
  assert.equal(first.waiting,1);
  assert.equal(first.running,1);
  assert.equal(first.rows[0].state,'wait');
  assert.equal(model.action('resolve',first.rows[0].key),true);
  assert.equal(model.refresh().running,2);
  model.change('lang','en');
  assert.equal(model.refresh().waiting,0);
  assert.equal(touched,0);
  model.reset();
  assert.equal(model.refresh().waiting,1);
  assert.equal(model.change('live',true),true);
  assert.equal(model.refresh().rows.length,0);
  assert.equal(touched,2);
  assert.equal(model.action('resolve',first.rows[0].key),false);
});

test('Only new explicit signals notify. Snooze, dismiss and restore never authorize a request',()=>{
  const f=fixture();
  const {model,signals}=f;
  signals.sessions=[session([event('PermissionRequest',-2)],'codex'),session([event('PermissionPrompt',-1)])];
  assert.equal(model.refresh().waiting,1);
  assert.equal(f.count(),0);
  signals.sessions[1].events.push(event('PostToolUse',0));
  assert.equal(model.refresh().waiting,0);
  f.advance(1);
  signals.sessions[1].events.push(event('PermissionPrompt',1,'second'));
  const v=model.refresh();
  assert.equal(v.rows.length,2);
  assert.equal(v.added,1);
  const key=v.rows[0].key;
  assert.equal(model.refresh().added,0);
  assert.equal(model.action('snooze',key),true);
  assert.equal(model.refresh().waiting,0);
  f.advance(60001);
  assert.equal(model.refresh().waiting,1);
  assert.equal(f.count(),2);
  assert.equal(model.action('dismiss',key),true);
  assert.equal(model.refresh().waiting,0);
  assert.equal(model.action('restore',key),true);
  assert.equal(model.refresh().waiting,1);
  assert.equal(f.count(),2);
  f.advance(130000);
  assert.equal(model.refresh().waiting,0);
  assert.equal(model.action('dismiss',key),false);
  assert.equal(f.count(),2);
});

test('Only the main process handles exact Desktop destinations, labels and marks stay separate',()=>{
  const f=fixture();
  const {model,logs}=f;
  logs.sessions=[{...session([{...event('task_started'),turn:'private-turn'}],'codex'),name:'等待处理'}];
  logs.routes.set(codex,'bound');
  const v=model.refresh();
  assert.equal(v.rows[0].name,'等待处理');
  assert.doesNotMatch(JSON.stringify(v),/private-turn|bound|12345678/);
  assert.equal(model.action('resume',v.rows[0].key),uri);
  assert.equal(model.action('resume',uri),false);
  model.change('titles',false);
  assert.doesNotMatch(JSON.stringify(model.refresh()),/等待处理/);
  logs.routes.set(codex,'invalid');
  const row=model.refresh().rows[0];
  assert.equal(model.action('resume',v.rows[0].key),false);
  assert.equal(model.action('resume',row.key),false);
  for(const s of [uri+'\n',uri+'?foo',uri.replace('codex','https'),uri.replace('threads','threadx'),null])
    assert.equal(validLink(s),false);
  logs.sessions[0].events.push(event('task_complete'));
  assert.equal(model.action('archive',model.refresh().rows[0].key),true);
  assert.equal(model.refresh().rows.length,0);
  assert.doesNotMatch(JSON.stringify(model.settings()),/private-turn|bound|12345678|等待处理/);
});

test('Settings cannot activate an unknown source or write arbitrary preference keys',()=>{
  const {model}=fixture();
  for(const [key,value] of [['lang','fr'],['idle',3],['titles',1],['live','on'],['__proto__',{}]])
    assert.equal(model.change(key,value),false);
  assert.equal(model.change('alerts',false),true);
  assert.equal(model.settings().alerts,false);
});

test('Tray badge keeps its cat and independent dot. Panels clamp to secondary monitor work areas',()=>{
  const base=Buffer.alloc(4096);
  const quiet=badgeBitmap(base,0,0), waiting=badgeBitmap(base,0,1);
  assert.notDeepEqual(quiet,waiting);
  assert.notDeepEqual(waiting,badgeBitmap(base,1,1));
  assert.deepEqual(badgeBitmap(base,10,1),badgeBitmap(base,99,1));
  assert.equal(base.every(n=>n===0),true);
  const work={x:-1600,y:-300,width:1500,height:860};
  assert.deepEqual(position(work,{x:-104,y:561}),{x:-536,y:-36,width:428,height:588});
  assert.equal(position(work,{x:-1600,y:-320}).y,-292);
  assert.equal(position({...work,height:520},{x:-1000,y:0}).height,504);
});
