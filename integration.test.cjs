'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
const {project,adapters}=require('./adapters.cjs');
const {parse,classify,Inbox,SessionList}=require('./engine.js');

function home(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bell-sandbox-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const env={HOME:dir,PATH:process.env.PATH};
  const run=(script,args,input='',ok=true)=>{
    const result=spawnSync(process.execPath,[path.join(__dirname,script),...args],{env,input,encoding:'utf8'});
    if(ok) assert.equal(result.status,0,result.stderr);
    else assert.notEqual(result.status,0);
    return result.stdout;
  };
  const cli=(args,ok=true)=>JSON.parse(run('agentbell.cjs',[...args,'--json'],'',ok)||'null');
  const change=args=>cli([...args,'--apply',cli(args).token]);
  return {dir,env,run,cli,change};
}
for (const source of ['codex','claude']) {
  test(source+' installation preserves third party hooks, rejects stale previews and restores exact bytes',t=>{
    const {dir,cli,change,run}=home(t);
    const sub=source==='codex'?'.codex':'.claude';
    const p=path.join(dir,sub,source==='codex'?'hooks.json':'settings.json');
    fs.mkdirSync(path.dirname(p));
    const existing={theme:'test',hooks:{Stop:[{hooks:[{type:'command',command:'orca-existing'}]}],PreToolUse:[]}};
    const old=JSON.stringify(existing);
    fs.writeFileSync(p,old);
    const setup=['setup','--source',source], uninstall=['uninstall','--source',source];
    const preview=cli(setup);
    assert.ok(preview.changed && !preview.summary.includes('orca-existing'));
    assert.equal(fs.readFileSync(p,'utf8'),old);
    fs.appendFileSync(p,'\n');
    cli([...setup,'--apply',preview.token],false);
    assert.equal(fs.readFileSync(p,'utf8'),old+'\n');
    change(setup);
    assert.equal(cli(setup).changed,false);
    const data=JSON.parse(fs.readFileSync(p,'utf8'));
    assert.equal(data.hooks.Stop.length,2);
    assert.deepEqual(data.hooks.Stop[0],existing.hooks.Stop[0]);
    assert.equal(data.theme,'test');
    assert.ok(cli(['doctor','--source',source])[0].active);
    run('hook.cjs',['--source',source],JSON.stringify({session_id:'sample',hook_event_name:'UserPromptSubmit'}));
    assert.ok(cli(['doctor','--source',source])[0].last);
    change(uninstall);
    assert.equal(fs.readFileSync(p,'utf8'),old+'\n');
    assert.equal(cli(uninstall).changed,false);
    for(const name of fs.readdirSync(path.join(dir,'.agentbell/backups')))
      assert.equal(fs.statSync(path.join(dir,'.agentbell/backups',name)).mode&0o077,0);
  });
}
test('Invalid configs, symlinks and modified previews fail closed',t=>{
  const {dir,cli}=home(t);
  const p=path.join(dir,'.claude/settings.json');
  fs.mkdirSync(path.dirname(p));
  for(const invalid of ['{','null','{"hooks":{"Stop":false}}']) {
    fs.writeFileSync(p,invalid);
    cli(['setup','--source','claude'],false);
    assert.equal(fs.readFileSync(p,'utf8'),invalid);
  }
  fs.renameSync(p,p+'-old');
  fs.symlinkSync(p+'-old',p);
  cli(['setup','--source','claude'],false);
});
test('New configurations can be removed without overwriting later edits',t=>{
  const {dir,change}=home(t);
  const p=path.join(dir,'.claude/settings.json');
  const setup=['setup','--source','claude'],undo=['uninstall','--source','claude'];
  change(setup);change(undo);
  assert.equal(fs.existsSync(p),false);
  change(setup);
  const config=JSON.parse(fs.readFileSync(p));
  config.editor='untouched';
  fs.writeFileSync(p,JSON.stringify(config));
  change(undo);
  assert.deepEqual(JSON.parse(fs.readFileSync(p)),{editor:'untouched'});
});
test('Mixed providers isolate identical IDs, v1 aliases migrate, no raw data escapes',t=>{
  const {dir,run}=home(t);
  const input={session_id:'secret-session',cwd:'/secret-dir/alias',hook_event_name:'PermissionRequest',
    message:'secret',prompt:'secret prompt',tool_input:{command:'secret'},request_id:'secret-id',tool_use_id:'private'};
  for(const source of ['codex','claude'])
    assert.equal(run('hook.cjs',['--source',source,'--project'],JSON.stringify(input)),'');
  const feed=fs.readFileSync(path.join(dir,'.agentbell/signals.jsonl'),'utf8');
  assert.doesNotMatch(feed,/secret|alias|private/);
  const old={agentbell:1,session:project(input).session,kind:'Stop',ts:Date.now()};
  const groups=parse(feed+JSON.stringify(old)).groups;
  assert.equal(groups.size,2);
  assert.equal(groups.get('codex:'+old.session).length,2);
  assert.equal(groups.get('claude:'+old.session).length,1);
  assert.equal(project({...input,hook_event_name:'Notification',notification_type:'idle_prompt'},1,'claude'),null);
  assert.equal(project({...input,hook_event_name:'Notification',notification_type:'permission_prompt'},1,'claude').confidence,'prompt');
  assert.equal(project({...input,hook_event_name:'Notification',notification_type:'permission_prompt'}),null);
});
const base=1800000000000;
const event=(kind,dt=0,extra={})=>({kind,ts:base+dt,...extra});
const state=(events,at=0)=>classify(events,base+at);
const session=(events,at=0)=>({id:'a',...state(events,at)});
test('Automatic review stays silent; a real prompt promotes the request exactly once',()=>{
  const box=new Inbox(), events=[event('PermissionRequest',-6000,{tool:'a'})];
  box.update([],base-7000);
  assert.equal(state(events).state,'verify');
  assert.deepEqual(box.update([session(events)],base),[]);
  assert.equal(state([...events,event('PostToolUse',0,{tool:'a'})]).state,'busy');
  events.push(event('PermissionPrompt'));
  assert.deepEqual(box.update([session(events)],base),['a']);
  assert.deepEqual(box.update([session(events)],base+1),[]);
  assert.equal(state(events,125000).state,'verify');
  assert.equal(state(events,86400000).state,'unknown');
  assert.deepEqual(new Inbox().update([session(events)],base),[]);
});
test('Two calls of the same tool with and without correlation IDs',()=>{
  const pending=['a','b'].map(call=>event('PermissionRequest',-100,{tool:'run',call}));
  const result=state([...pending,event('PostToolUse',0,{tool:'run',call:'b'})]);
  assert.equal(result.requests.length,1);
  assert.equal(state([...pending,event('PostToolUse',0,{call:'c',tool:'run'})]).requests.length,2);
  const uncertain=state([...pending,event('PostToolUse',0,{tool:'run'})]);
  assert.equal(uncertain.state,'verify');
  assert.match(uncertain.reason,/同名/);
  assert.equal(state([...pending,event('Interrupt')]).state,'interrupted');
});
test('Prompt decline, input reply, explicit errors and late signals',()=>{
  assert.equal(state([event('InputPrompt'),event('ElicitationResult')]).state,'busy');
  assert.equal(state([event('PermissionPrompt'),event('Stop')]).state,'done');
  assert.equal(state([event('PermissionRequest'),event('PostToolUseFailure')]).state,'failed');
  assert.equal(state([event('PostToolUseFailure'),event('PostToolUse')]).state,'busy');
  assert.equal(state([event('StopFailure'),event('SessionEnd')]).state,'failed');
  assert.equal(state([event('UserPromptSubmit',0,{turn:'b'}),event('StopFailure',0,{turn:'a'})]).state,'busy');
  assert.equal(state([event('PermissionPrompt',45000)]).state,'unknown');
});
test('Snooze, resolve during snooze, dismiss and next request are independent',()=>{
  const box=new Inbox();
  box.update([],base);
  const row=session([event('InputPrompt')]);
  box.update([row],base);
  box.mute(row,base,true);
  assert.deepEqual(box.update([row],base+59999),[]);
  assert.deepEqual(box.update([row],base+60000),['a']);
  assert.deepEqual(box.update([row],base+60001),[]);
  box.mute(row,base+61000);
  assert.deepEqual(box.update([row],base+62000),[]);
  const next=session([event('PermissionPrompt',63000)],63000);
  assert.deepEqual(box.update([next],base+63000),['a']);
  box.mute(next,base+63000,true);
  assert.deepEqual(box.update([],base+140000),[]);
});
test('Provider isolation and sleep never re-notify a stale approval',()=>{
  const menu=require('./menu-model.js'),box=new Inbox();
  const signal={hook_event_name:'Notification',session_id:'same',notification_type:'permission_prompt'};
  const feed=menu.decode([project(signal,base,'claude'),project({...signal,hook_event_name:'PermissionRequest'},base)].map(x=>JSON.stringify(x)).join('\n'));
  box.update([],base-1);
  const now=menu.snapshot(feed,base,box);
  assert.equal(now.title,'2');
  assert.equal(now.added.length,1);
  assert.equal(now.rows[0].source,'claude');
  box.mute(now.rows[0],base);
  assert.equal(menu.snapshot(feed,base+1,box).title,'1');
  const later=menu.snapshot(feed,base+600000,box);
  assert.equal(later.counts.verify,2);
  assert.equal(later.added.length,0);
  assert.equal(menu.snapshot(feed,base+86400001,box).rows.length,0);
});
function isolatedFocus(t,script) {
  const {dir,env}=home(t);
  const r=spawnSync(process.execPath,['-e',[
    "const fs=require('node:fs'),assert=require('node:assert/strict');",
    "const store=require('./private.cjs'),{project}=require('./adapters.cjs'),{list,focus}=require('./focus.cjs');",
    "const id='12345678-1234-4567-8901-123456789abc';",
    "const input={session_id:id,hook_event_name:'PermissionRequest',cwd:'/hidden/demo'};",
    "const add=(source,env,data=input)=>{const e=project(data,Date.now(),source);store.save(e,data,{project:true},env);return source+':'+e.session};",
    script].join('\n')],{env,cwd:__dirname,encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  return dir;
}
test('iTerm GUID only, hidden in listing, reuse refuses both sessions',t=>{
  isolatedFocus(t,[
    "const env={ITERM_SESSION_ID:'w0t0p0:'+id};const key=add('claude',env);",
    "assert.deepEqual(list()[key],{label:'demo',type:'iterm'});",
    "assert.ok(focus(key,(p,args)=>{assert.equal(args.at(-1),id);return 'selected'}));",
    "assert.equal(focus(key,()=> 'missing'),false);",
    "const other=add('codex',env);assert.equal(list()[other].type,'');assert.equal(focus(key,assert.fail),false);",
    "assert.equal(focus('../escape',assert.fail),false);",
    "assert.equal(store.destination(input,'claude',{ITERM_SESSION_ID:'bad;echo'}),null);",
    "assert.equal(store.destination(input,'claude',{...env,TMUX:'x'}),null);"
  ].join('\n'));
});
test('Codex checks matching local transcript before opening a fixed URL',t=>{
  isolatedFocus(t,[
    "input.transcript_path='rollout-2026-01-01T00-00-00-'+id+'.jsonl';const key=add('codex',{});",
    "assert.equal(focus(key,assert.fail),false);",
    "const p=store.transcript(store.locator(key).target);fs.mkdirSync(require('node:path').dirname(p),{recursive:true});fs.writeFileSync(p,'');",
    "assert.ok(focus(key,(program,args)=>{assert.equal(program,'/usr/bin/open');assert.equal(args.at(-1),'codex://threads/'+id)}));",
    "const file=store.root+'/targets/'+key+'.json';assert.equal(fs.statSync(file).mode&0o077,0);",
    "store.sweep(Date.now()+store.day+1);assert.equal(fs.existsSync(file),false);"
  ].join('\n'));
});
function isolatedLogFocus(t,script) {
  return isolatedFocus(t,[
    "const {hash}=require('./adapters.cjs');",
    "const name='rollout-2026-01-01T00-00-00-'+id+'.jsonl',file=store.transcript({id,name});",
    "fs.mkdirSync(require('node:path').dirname(file),{recursive:true});",
    "const key='log:'+hash(file), route=()=>list(false,[key],true)[key];",
    "const meta=(extra={})=>JSON.stringify({type:'session_meta',payload:{id,source:'vscode',originator:'Codex Desktop',...extra}})+'\\n';",
    "fs.writeFileSync(file,meta());",
    script
  ].join('\n'));
}
test('A verified desktop log opens only the corresponding Codex thread without a hook',t=>{
  isolatedLogFocus(t,[
    "const target=route();assert.equal(target.type,'codex');assert.ok(target.binding);",
    "assert.ok(!JSON.stringify(target).includes(id));assert.equal(list()[key],undefined);",
    "assert.equal(focus(key,assert.fail),false);assert.equal(focus(key,assert.fail,'wrong'),false);",
    "fs.appendFileSync(file,'untrusted progress');",
    "assert.ok(focus(key,(cmd,args)=>{assert.equal(cmd,'/usr/bin/open');assert.deepEqual(args,['-b','com.openai.codex','codex://threads/'+id])},target.binding));",
    "fs.renameSync(file,file+'.old');fs.writeFileSync(file,meta());",
    "assert.equal(focus(key,assert.fail,target.binding),false);"
  ].join('\n'));
});
test('Subagents, imported logs, mismatched metadata and CLI logs without a locator stay local',t=>{
  isolatedLogFocus(t,[
    "const stamp=route().binding;",
    "for(const line of [meta({source:{subagent:{}}}),meta({agent_role:'worker'}),meta({source:'cli'}),meta({originator:'extension'}),meta({id:'other'}),meta().trim(),'{',meta({extra:'x'.repeat(140000)})]){",
    "  fs.writeFileSync(file,line);assert.equal(route(),undefined);assert.equal(focus(key,assert.fail,stamp),false);",
    "}",
    "fs.writeFileSync(file,meta());const copy=store.root+'-import.jsonl';fs.copyFileSync(file,copy);",
    "const foreign='log:'+hash(copy);assert.equal(list(false,[foreign])[foreign],undefined);",
    "assert.equal(focus(foreign,assert.fail,stamp),false);"
  ].join('\n'));
});
test('Click rechecks log uniqueness, age, links and deletion',t=>{
  isolatedLogFocus(t,[
    "const stamp=route().binding,other=file.replace('T00','T01');",
    "fs.copyFileSync(file,other);assert.equal(focus(key,assert.fail,stamp),false);",
    "fs.unlinkSync(other);fs.utimesSync(file,new Date(1),new Date(1));assert.equal(focus(key,assert.fail,stamp),false);",
    "fs.renameSync(file,other);fs.symlinkSync(other,file);assert.equal(focus(key,assert.fail,stamp),false);",
    "fs.unlinkSync(file);assert.equal(focus(key,assert.fail,stamp),false);"
  ].join('\n'));
});
test('Read-only terminal routes follow the matching hook and reject a rebound handle',t=>{
  isolatedLogFocus(t,[
    "fs.writeFileSync(file,meta({source:'cli',originator:'codex_cli_rs'}));",
    "const hook=add('codex',{ORCA_TERMINAL_HANDLE:'term_first'});",
    "const log=route(),peer=list(false,[],true)[hook];assert.equal(log.type,'orca');",
    "let calls=[];const run=(cmd,args)=>{calls.push(args[1]);return JSON.stringify({terminal:{handle:'term_first',connected:true},focus:{handle:'term_first'}})};",
    "assert.ok(focus(key,run,log.binding));assert.deepEqual(calls,['show','switch']);",
    "add('codex',{ORCA_TERMINAL_HANDLE:'term_second'});",
    "assert.equal(focus(key,assert.fail,log.binding),false);assert.equal(focus(hook,assert.fail,peer.binding),false);",
    "add('claude',{ORCA_TERMINAL_HANDLE:'term_second'});assert.equal(route(),undefined);"
  ].join('\n'));
});

test('Orca focus checks handle and connection and never falls through to another host',t=>{
  isolatedFocus(t,[
    "const key=add('codex',{ORCA_TERMINAL_HANDLE:'term_test',ITERM_SESSION_ID:id});",
    "let calls=[];const stub=(program,args)=>{calls.push(args[1]);return JSON.stringify({result:{terminal:{handle:'term_test',connected:true},focus:{handle:'term_test',navigated:true}}})};",
    "assert.equal(focus(key,stub),true);assert.deepEqual(calls,['show','switch']);",
    "assert.equal(focus(key,()=>JSON.stringify({terminal:{handle:'term_other',connected:true}})),false);",
    "assert.equal(focus(key,()=>JSON.stringify({terminal:{handle:'term_test',connected:false}})),false);",
    "assert.equal(store.destination(input,'codex',{ORCA_TERMINAL_HANDLE:'--other',ITERM_SESSION_ID:id}),null);"
  ].join('\n'));
});
test('Cross-agent demo includes the seven states in product order',()=>{
  const menu=require('./menu-model.js');
  const rows=menu.snapshot(menu.example(0),menu.demoTime,new Inbox()).all;
  assert.deepEqual(rows.map(r=>r.state),['wait','verify','failed','busy','interrupted','done','unknown']);
  assert.deepEqual(new Set(rows.map(r=>r.source)),new Set(['claude','codex','gemini','antigravity','pi','trae-cn']));
});
test('Concurrent unprivileged return cannot dismiss an earlier same-tool permission',()=>{
  const events=[event('PreToolUse',-30,{tool:'a',call:'1'}),event('PermissionRequest',-25,{tool:'a'}),
    event('PermissionPrompt',-20),event('PreToolUse',-15,{tool:'a',call:'2'}),event('PostToolUse',-10,{tool:'a',call:'2'})];
  assert.equal(state(events).state,'wait');
  assert.equal(state([...events,event('PostToolUse',0,{tool:'a',call:'1'})]).state,'busy');
});
test('Unconfirmed requests cannot create automatic alerts but support a manual reminder',()=>{
  const row=session([event('PermissionRequest')]),box=new Inbox();
  box.update([],base-1);
  assert.deepEqual(box.update([row],base),[]);
  box.mute(row,base,true);
  assert.deepEqual(box.update([row],base+60001),['a']);
  assert.deepEqual(box.update([row],base+63000),[]);
  assert.ok(box.unread.has('a'));
  box.update([],base+66000);
  assert.equal(box.unread.size,0);
});
test('Unexpected source, fake prompt and invalid timestamps cannot generate attention',()=>{
  const row={agentbell:2,session:'abcdef123456',ts:base,kind:'PermissionPrompt'};
  for(const record of [{...row,source:'codex'},{...row,source:'other'},{...row,source:'claude',ts:'today'}])
    assert.equal(parse(JSON.stringify(record)).groups.size,0);
  const data=parse(JSON.stringify({...row,source:'codex',kind:'PermissionRequest',confidence:'prompt'}));
  assert.equal(state([...data.groups.values()][0]).state,'verify');
});
test('Batched tool results and age transitions retain unresolved rows without replay',()=>{
  const events=[event('PermissionRequest',-450000,{tool:'a'}),event('PermissionPrompt',-440000,{tool:'a'}),
    event('PermissionRequest',-300,{tool:'b'}),event('PermissionPrompt',-100,{tool:'b'})];
  assert.equal(state(events).state,'wait');
  const older=state([...events,event('PostToolUse',0,{tool:'b'})]);
  assert.equal(older.state,'verify');
  assert.equal(older.ts,base-450000);
});
test('Uninstall respects manually modified groups and releases stale tracking after a manual deletion',t=>{
  const {dir,cli,change}=home(t);
  const p=path.join(dir,'.codex/hooks.json');
  const setup=['setup','--source','codex'],undo=['uninstall','--source','codex'];
  change(setup);
  const config=JSON.parse(fs.readFileSync(p));
  config.hooks.Stop[0].hooks[0].command='user-customized';
  fs.writeFileSync(p,JSON.stringify(config));
  change(undo);
  assert.deepEqual(JSON.parse(fs.readFileSync(p)),{hooks:{Stop:config.hooks.Stop}});
  change(setup);
  fs.unlinkSync(p);
  assert.ok(cli(undo).summary.includes('清理'));
  change(undo);
  assert.equal(fs.existsSync(p),false);
  assert.ok(cli(setup).changed);
});
test('A damaged signal destination is observable and never changes a host decision',t=>{
  const {dir,change,cli,run}=home(t);
  change(['setup','--source','claude']);
  const feed=path.join(dir,'.agentbell/signals.jsonl');
  fs.symlinkSync(path.join(dir,'elsewhere'),feed);
  const result=run('hook.cjs',['--source','claude'],JSON.stringify({hook_event_name:'Stop',session_id:'s'}));
  assert.equal(result,'');
  assert.equal(fs.existsSync(path.join(dir,'elsewhere')),false);
  assert.match(cli(['doctor','--source','claude'])[0].state,/异常/);
});
test('Labels and routing data never leak into v2 signals',t=>{
  const {dir,env,run,cli}=home(t);
  env.ORCA_TERMINAL_HANDLE='term_privatefixture';
  const input={hook_event_name:'Stop',session_id:'secret',cwd:'/private/test/hidden',tool_input:{api_key:'private'}};
  run('hook.cjs',['--source','claude','--label','Custom'],JSON.stringify(input));
  const key='claude:'+project(input,base,'claude').session;
  const feed=fs.readFileSync(path.join(dir,'.agentbell/signals.jsonl'),'utf8');
  assert.doesNotMatch(feed,/private|hidden|secret|Custom|term_/);
  assert.deepEqual(cli(['targets'])[key],{label:'Custom',type:'orca'});
  run('hook.cjs',['--source','claude'],JSON.stringify({...input,hook_event_name:'SessionEnd'}));
  assert.deepEqual(cli(['targets']),{});
});

const gem=(name,extra={})=>project({session_id:'same',hook_event_name:name,...extra},base,'gemini');
const ag=(name,extra={})=>project({conversationId:'same',hookEventName:name,...extra},base,'antigravity');
test('Gemini CLI alerts only on ToolPermission and keeps unresolved cancellations for verification',()=>{
  const box=new Inbox(), events=[gem('SessionStart')];
  assert.equal(state(events).state,'unknown');
  events.push(gem('BeforeAgent'),gem('PreCompress'),gem('BeforeTool',{tool_name:'write_file'}));
  box.update([session(events)],base);
  assert.equal(gem('Notification',{notification_type:'idle',message:'ToolPermission'}),null);
  assert.equal(gem('PermissionRequest'),null);
  const prompt=gem('Notification',{notification_type:'ToolPermission'});
  events.push(prompt,prompt);
  assert.equal(state(events).state,'wait');
  assert.deepEqual(box.update([session(events)],base),['a']);
  assert.deepEqual(box.update([session(events)],base),[]);
  assert.equal(state(events,120001).state,'verify');
  assert.equal(state(events,86400001).state,'unknown');
  for(const end of ['AfterAgent','SessionEnd','BeforeAgent'])
    assert.ok(!state([...events,gem(end)]).pending);
  events.push(gem('AfterTool',{tool_name:'write_file',tool_response:{}}));
  assert.equal(state(events).state,'busy');
  box.update([session(events)],base);
  assert.equal(box.unread.size,0);
  events.push(gem('AfterAgent'),gem('SessionEnd'),gem('SessionEnd'));
  assert.equal(state(events).state,'done');
});
test('Gemini CLI does not dismiss on an unrelated result or guess among concurrent calls',()=>{
  const start=tool_name=>gem('BeforeTool',{tool_name});
  const end=tool_name=>gem('AfterTool',{tool_name});
  const ask=gem('Notification',{notification_type:'ToolPermission'});
  const events=[start('edit'),ask,start('read'),end('read')];
  assert.equal(state(events).state,'wait');
  assert.equal(state([...events,end('edit')]).state,'busy');
  assert.equal(state([start('edit'),start('edit'),ask,end('edit')]).state,'verify');
  assert.equal(state([start('edit'),start('read'),ask,end('read')]).state,'verify');
  assert.equal(state([ask,gem('AfterTool',{tool_response:{error:'denied'}})]).state,'failed');
});
test('Antigravity model calls and background tasks cannot complete a turn or trigger a prompt',()=>{
  const events=[ag('SessionStart'),ag('PreInvocation'),ag('PostInvocation')];
  assert.equal(state(events).state,'busy');
  const toolCall={name:'ask_question',id:'private-call',args:{questions:['secret']}};
  events.push(ag('PreToolUse',{toolCall}),ag('PostToolUse',{toolCall,result:'secret'}));
  assert.equal(events[3].call,events[4].call);
  assert.equal(state(events).state,'busy');
  assert.equal(ag('PermissionPrompt'),null);
  assert.equal(ag('Stop'),null);
  events.push(ag('Stop',{fullyIdle:false}));
  assert.equal(state(events).state,'busy');
  events.push(ag('Stop',{fullyIdle:true}),ag('PostInvocation'));
  assert.equal(state(events).state,'done');
  events.push(ag('PreInvocation'));
  assert.equal(state(events).state,'busy');
  events.push(ag('PostToolUse',{toolCall,error:'secret'}));
  assert.equal(state(events).state,'failed');
  events.push(ag('PostToolUse',{toolCall,error:''}));
  assert.equal(state(events).state,'busy');
  events.push(ag('Stop',{terminationReason:'ERROR',fullyIdle:true}));
  assert.equal(state(events).state,'failed');
  events.push(ag('PreInvocation'),ag('Stop',{fullyIdle:true,terminationReason:'USER_CANCELED'}));
  assert.equal(state(events).state,'interrupted');
  assert.equal(events.at(-1).kind,'Interrupt');
  assert.doesNotMatch(JSON.stringify(events),/ask_question|secret|private-call/);
});
test('All four providers and an Antigravity child remain separate, with source-specific allowlists',()=>{
  const input={session_id:'same',hook_event_name:'UserPromptSubmit'};
  const entries=[project(input,base),project(input,base,'claude'),gem('BeforeAgent'),ag('PreInvocation'),
    ag('Stop',{fullyIdle:true,rootConversationId:'same',conversationId:'child'})];
  const bad=[{...entries[3],kind:'PermissionPrompt'},{...entries[2],kind:'PermissionRequest'},
    {...entries[3],source:['claude']},{...entries[2],kind:'InputPrompt'}];
  assert.equal(project(input,base,'antigravity'),null);
  assert.equal(project({conversationId:'a',hookEventName:'PreInvocation'},base,'gemini'),null);
  const {groups}=parse([...entries,...bad].map(e=>JSON.stringify(e)).join('\n'));
  assert.equal(groups.size,5);
  assert.deepEqual([...groups.values()].map(e=>state(e).state),['busy','busy','busy','busy','done']);
});
for(const source of ['gemini','antigravity']) {
  const native=source==='antigravity';
  const file=native?'.gemini/config/hooks.json':'.gemini/settings.json';
  const setup=['setup','--source',source], undo=['uninstall','--source',source];
  test(source+' installs passive hooks, preserves other handlers and restores original bytes',t=>{
    const {dir,env,cli,change,run}=home(t);
    const target=path.join(dir,file);
    const group={matcher:'.*',hooks:[{type:'command',command:'orca-existing'}]};
    const existing=native?{formatter:{enabled:false,PostToolUse:[group],Stop:[{command:'echo ok'}]}}:
      {hooksConfig:{disabled:['legacy']},hooks:{BeforeTool:[group]},theme:'local'};
    const raw=JSON.stringify(existing);
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.writeFileSync(target,raw);
    const preview=cli(setup);
    assert.match(preview.summary,/hook\.cjs/);
    assert.doesNotMatch(preview.summary,/orca-existing/);
    assert.equal(fs.readFileSync(target,'utf8'),raw);
    fs.appendFileSync(target,'\n');
    cli([...setup,'--apply',preview.token],false);
    change(setup);
    assert.equal(cli(setup).changed,false);
    const data=JSON.parse(fs.readFileSync(target,'utf8'));
    if(native) assert.deepEqual(data.formatter,existing.formatter);
    else assert.deepEqual(data.hooks.BeforeTool[0],group);
    const hooks=native?data.agentbell:data.hooks;
    assert.deepEqual(Object.keys(hooks).sort(),[...adapters[source].hooks].sort());
    const handler=native?hooks.SessionStart[0]:hooks.SessionStart[0].hooks[0];
    assert.equal(handler.timeout,native?3:3000);
    if(native) assert.deepEqual(hooks.PreToolUse,[{matcher:'*',hooks:[handler]}]);
    const doctor=()=>cli(['doctor','--source',source])[0];
    assert.ok(doctor().active && doctor().orca && !doctor().last);
    const fields=native?{hookEventName:'SessionStart',conversationId:'sensitive'}:
      {hook_event_name:'SessionStart',session_id:'sensitive'};
    const input=JSON.stringify({...fields,lastUserInput:'sensitive',cwd:'/sensitive',details:{command:'sensitive'}});
    const result=spawnSync('/bin/sh',['-c',handler.command],{env,input,encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    assert.deepEqual(JSON.parse(result.stdout),{});
    assert.equal(result.stderr,'');
    assert.ok(doctor().last);
    const feed=fs.readFileSync(path.join(dir,'.agentbell/signals.jsonl'),'utf8');
    assert.doesNotMatch(feed,/sensitive/);
    const key=source+':'+JSON.parse(feed).session;
    assert.deepEqual(cli(['targets'])[key],{label:'',type:''});
    assert.deepEqual(JSON.parse(run('hook.cjs',['--source',source],'{')),{});
    assert.match(doctor().state,/异常/);
    change(undo);
    assert.equal(fs.readFileSync(target,'utf8'),raw+'\n');
    assert.equal(cli(undo).changed,false);
  });
  test(source+' rejects invalid or manually managed hooks and removes only its own new file',t=>{
    const {dir,cli,change,run}=home(t);
    const target=path.join(dir,file);
    change(setup);
    change(undo);
    assert.ok(!fs.existsSync(target));
    for(const raw of ['{',native?'{"formatter":{"PreInvocation":1}}':'{"hooks":{"Notification":true}}',
      run('hook.cjs',['--source',source,'--config'])]) {
      fs.writeFileSync(target,raw);
      cli(setup,false);
      assert.equal(fs.readFileSync(target,'utf8'),raw);
    }
  });
}
test('Antigravity preserves name collisions and edited definitions, including disabled hooks',t=>{
  const {dir,cli,change}=home(t);
  const target=path.join(dir,'.gemini/config/hooks.json');
  const setup=['setup','--source','antigravity'];
  change(setup);
  const data=JSON.parse(fs.readFileSync(target,'utf8'));
  data.agentbell.enabled=false;
  const raw=JSON.stringify(data);
  fs.writeFileSync(target,raw);
  assert.match(cli(['doctor','--source','antigravity'])[0].state,/禁用/);
  cli(setup,false);
  change(['uninstall','--source','antigravity']);
  cli(setup,false);
  assert.equal(fs.readFileSync(target,'utf8'),raw);
});
test('Google hosts share a parent directory but not a configuration, trust switch or return target',t=>{
  const {dir,cli,change}=home(t);
  change(['setup','--source','antigravity']);
  const target=path.join(dir,'.gemini/settings.json');
  fs.writeFileSync(target,'{"hooksConfig":{"enabled":false}}');
  change(['setup','--source','gemini']);
  assert.equal(JSON.parse(fs.readFileSync(target)).hooksConfig.enabled,false);
  assert.match(cli(['doctor','--source','gemini'])[0].state,/已禁用/);
  change(['uninstall','--source','gemini']);
  assert.ok(cli(['doctor','--source','antigravity'])[0].active);
  const {destination}=require('./private.cjs');
  const env={ORCA_TERMINAL_HANDLE:'term_test'};
  assert.equal(destination({},'gemini',env).type,'orca');
  assert.equal(destination({transcriptPath:'/antigravity-ide/example'},'antigravity',env),null);
  assert.equal(destination({transcriptPath:'/antigravity-cli/antigravity-ide/brain/example'},'antigravity',env),null);
  assert.equal(destination({transcriptPath:'/antigravity-cli/brain/example'},'antigravity',env).type,'orca');
});
test('Antigravity native hook commands survive a full background cycle without capturing content',t=>{
  const {dir,env,change}=home(t);
  change(['setup','--source','antigravity']);
  const {agentbell}=JSON.parse(fs.readFileSync(path.join(dir,'.gemini/config/hooks.json')));
  const feed=path.join(dir,'.agentbell/signals.jsonl');
  const toolCall={id:'private-id',name:'private-tool',args:{text:'private-text'}};
  for(const [hookEventName,extra,expected] of [
    ['SessionStart',{},'unknown'],['PreInvocation',{},'busy'],['PostInvocation',{},'busy'],
    ['PreToolUse',{toolCall},'busy'],['PostToolUse',{toolCall,result:'private-result'},'busy'],
    ['Stop',{fullyIdle:false},'busy'],['Stop',{fullyIdle:true},'done']
  ]) {
    const group=agentbell[hookEventName][0];
    const command=group.hooks?.[0].command||group.command;
    const input=JSON.stringify({conversationId:'private-session',hookEventName,lastUserInput:'private-prompt',...extra});
    const result=spawnSync('/bin/sh',['-c',command],{env,input,encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    assert.deepEqual(JSON.parse(result.stdout),{});
    const raw=fs.readFileSync(feed,'utf8');
    assert.doesNotMatch(raw,/private-/);
    assert.equal(classify([...parse(raw).groups.values()][0]).state,expected);
  }
});

const island=require('./island-model.js');
const menuModel=require('./menu-model.js');
test('Desktop versions compare every byte of the digest, even with identical display prefixes',()=>{
  const running='a'.repeat(64), changed='a'.repeat(63)+'0';
  assert.equal(island.versionInfo(running,running).state,'same');
  assert.equal(island.versionInfo(running,changed).state,'changed');
  assert.equal(island.versionInfo(changed,changed).state,'same');
});
test('Unavailable desktop scripts and invalid startup fingerprints never imply a match or leak input',()=>{
  const digest='f'.repeat(64);
  for(const value of [undefined,null,'','abcdef012345','private-folder','g'.repeat(64)]) {
    for(const pair of [[value,value],[value,digest],[digest,value]]) {
      const v=island.versionInfo(...pair);
      assert.equal(v.state,'unknown');
      assert.doesNotMatch(JSON.stringify(v),/private-folder/);
    }
  }
});

function harness() {
  const sheet=new island.State(), box=new Inbox();
  const feed={sessions:[]};
  const add=(id,kind='PermissionPrompt')=>{
    const row={id,source:'claude',name:'private label · '+id,events:[event(kind)]};
    feed.sessions.push(row);
    return row;
  };
  const update=(delta=0,allow=true)=>{
    const now=base+delta;
    const view=menuModel.snapshot(feed,now,box);
    const opened=sheet.update(view,allow,now);
    return {view,opened,layout:sheet.layout(view,false,now,850)};
  };
  update();
  return {add,sheet,box,update,feed};
}
test('Menu-only counts all running sessions, even off-page, independently of attention',()=>{
  const {add,update}=harness();
  add('request');
  add('finished','Stop');
  const waiting=update().view;
  assert.deepEqual(menuModel.badge(waiting,false),{text:'0',label:'执行中 0 · 等你回应 1'});
  assert.deepEqual(menuModel.badge(waiting,true),{text:'1',label:'需关注 1 · 等你回应 1'});
  for(let i=0;i<15;i++) add('busy-'+i,'UserPromptSubmit').source=i%2?'codex':'claude';
  const active=update().view;
  assert.ok(active.hidden>0);
  assert.deepEqual(menuModel.badge(active,false),{text:'15',label:'执行中 15 · 等你回应 1'});
  assert.equal(menuModel.badge(active,true).text,'1');
  assert.equal(menuModel.badge(active,false,true).text,'演示 15');
});
test('Cat marks confirmed prompts across pages, once per session, independently of banner delivery',()=>{
  const {add,update}=harness();
  add('auto','PermissionRequest');
  add('failure','StopFailure');
  assert.equal(update().view.waiting,0);
  for(const kind of ['InputPrompt','ReviewPrompt','BrowserPrompt']) add(kind,kind);
  for(let i=0;i<12;i++) add('other-'+i);
  const task=add('last');
  task.events.push(event('InputPrompt',1));
  const {view,opened}=update(1,false);
  assert.equal(opened,false);
  assert.equal(view.waiting,16);
  assert.equal(menuModel.badge(view,false).text,'0');
  task.events.push(event('Stop',2));
  assert.equal(update(2,false).view.waiting,15);
  assert.equal(update(120002,false).view.waiting,0);
});
test('A muted prompt stays unmarked alongside an unrelated verification until the snooze expires',()=>{
  const {add,box,update}=harness();
  const task=add('parallel');
  task.events[0].call='a';
  const first=update().view;
  assert.equal(first.waiting,1);
  box.mute(first.all[0],base,true);
  assert.equal(update(1).view.waiting,0);
  task.events.push(event('PermissionRequest',20,{call:'b'}));
  const mixed=update(20).view;
  assert.equal(mixed.all[0].state,'wait');
  assert.equal(mixed.all[0].pending.length,2);
  assert.equal(mixed.waiting,0);
  assert.equal(update(60000).view.waiting,1);
  task.events.push(event('PostToolUse',60001,{call:'a'}));
  assert.equal(update(60001).view.waiting,0);
  task.events.push(event('PermissionPrompt',60002,{call:'b'}));
  assert.equal(update(60002).view.waiting,1);
});
test('Recent read-only view shows an explicit peer prompt on first load without a new notification',()=>{
  const feed=menuModel.withPeers({sessions:[]},{sessions:[
    {id:'claude:a',source:'claude',events:[event('PermissionPrompt')]}
  ]},true);
  const box=new Inbox();
  const view=menuModel.snapshot(feed,base,box);
  assert.deepEqual(view.added,[]);
  assert.equal(view.waiting,1);
  box.mute(view.all[0],base);
  assert.equal(menuModel.snapshot(feed,base+1,box).waiting,0);
  box.restore(view.all[0]);
  assert.equal(menuModel.snapshot(feed,base+2,box).waiting,1);
});
function aggregate() {
  const list=new SessionList(),inbox=new Inbox(),feed={sessions:[]};
  const add=(id,kind,dt=0)=>{
    const events=[event(kind,dt)];
    feed.sessions.push({source:id.split(':')[0],id,name:'private name',events});
    return events;
  };
  const at=(dt=0,options={})=>menuModel.snapshot(feed,base+dt,inbox,base+dt,{list,...options});
  return {list,add,at};
}
test('Reading a result hides it in every list and count, while the open detail remains readable',()=>{
  const {list,add,at}=aggregate();
  const id='codex:0123456789ab',events=add(id,'Stop');
  const view=at();
  assert.equal(view.active[0].unread,true);
  assert.equal(view.title,'');
  assert.equal(at(3000).active[0].unread,true);
  assert.ok(list.mark(view.all[0]));
  const read=at(3100,{detail:id});
  assert.equal(read.inspected.id,id);
  assert.equal(read.all.length+read.active.length+read.rows.length+read.counts.done,0);
  assert.ok(read.hasSignals && !at(3200).inspected);
  events.push(event('SessionEnd',3500));
  assert.equal(at(4000).all.length,0);
  const saved=list.records(base+4000);
  assert.deepEqual(saved,[[id,'done',base]]);
  const restored=new SessionList(saved,base+4000);
  assert.equal(at(5000,{list:restored}).all.length,0);
  add('claude:0123456789ab','Stop');
  assert.equal(at(6000,{list:restored}).all.length,1);
  events.push(event('UserPromptSubmit',6500));
  assert.equal(at(7000,{list:restored}).counts.busy,1);
  events.push(event('Stop',7500));
  assert.equal(at(8000,{list:restored}).counts.done,2);
  assert.deepEqual(restored.records(base+86400000),[]);
});
test('The list only persists validated pseudonyms, outcomes and timestamps',()=>{
  const {add,list,at}=aggregate();
  add('project/private','Stop');
  list.mark(at().all[0]);
  assert.deepEqual(list.records(base),[]);
  const malformed=[null,{},['codex:123456789abc','wait',base],['name','done',base],
    ['codex:123456789abc','done',base+90000],['codex:123456789abc','done',base-86400000]];
  assert.deepEqual(new SessionList(malformed,base).records(base),[]);
});
test('Hidden requests do not mask new prompts, concurrent requests or another tool result',()=>{
  const {list,add,at}=aggregate();
  const events=add('claude:0123456789ab','PermissionRequest');
  assert.ok(list.mark(at().active[0]));
  assert.equal(at(1).all.length,0);
  events.push(event('PermissionPrompt',10));
  const next=at(20);
  assert.deepEqual(next.added,['claude:0123456789ab']);
  assert.equal(list.mark(next.active[0]),false);
  events.push(event('PostToolUse',50));
  assert.equal(at(60).counts.busy,1);
  events.push(event('PermissionRequest',70),event('PermissionRequest',80));
  const multiple=at(100).active[0];
  assert.equal(multiple.pending.length,2);
  assert.equal(list.mark(multiple),false);
  assert.equal(at(86399999).counts.verify,1);
});
test('Expiry follows display settings, without treating quiet tasks or cleanup as new results',()=>{
  const {add,at,list}=aggregate();
  const quiet=add('codex:a','UserPromptSubmit');
  add('claude:b','Stop');
  add('claude:c','SessionEnd');
  add('claude:d','Interrupt');
  add('gemini:e','StopFailure');
  add('codex:f','PermissionRequest');
  assert.equal(at().all.length,4);
  const opts={prefs:{idle:5,keep:30}};
  assert.equal(at(299999,opts).counts.unknown,1);
  assert.equal(at(300000,opts).counts.unknown,0);
  assert.equal(at(899999).counts.unknown,1);
  assert.equal(at(900000).counts.unknown,0);
  quiet.push(event('PreToolUse',900100));
  assert.equal(at(901000).counts.busy,1);
  assert.equal(at(1799999,opts).counts.done,1);
  assert.equal(at(1800000,opts).counts.done,0);
  assert.equal(at(7199999).counts.done,1);
  assert.equal(at(7200000).counts.done,0);
  const late=at(86399999);
  assert.equal(late.title,'2');
  assert.ok(list.mark(late.all.find(r=>r.state==='failed')));
  assert.equal(at(86399999).title,'1');
  assert.equal(at(86400000).all.length,0);
});
test('Explicit log selection does not expose archived peers or miss a child still working',()=>{
  const {add,at}=aggregate();
  add('codex:log','Interrupt');
  add('claude:peer','Interrupt');
  const work=add('claude:child','SubagentStart');
  work.push(event('Stop',50));
  assert.equal(at(100).counts.busy,1);
  assert.equal(at(100,{selected:true}).counts.interrupted,1);
  work.push(event('SubagentStop',200));
  const ended=at(250).active[0];
  assert.equal(ended.state,'done');
  assert.equal(ended.ts,base+200);
});
test('Recap uses visible sessions and terminal events since the previous manual visit',()=>{
  const {add,list,at}=aggregate();
  add('claude:a','PermissionPrompt',-5000);
  add('codex:b','Stop',-70000);
  add('codex:c','Stop',-3000);
  add('gemini:d','StopFailure',-1000);
  add('antigravity:e','PreInvocation');
  const view=at();
  assert.equal(island.recap(view.all,0,base),'');
  assert.equal(island.recap(view.all,base-59000,base),'');
  const since=base-60000;
  assert.equal(island.recap(view.all,since,base),'离开 1 分钟   ·   1 待回应   1 新完成   1 新异常   1 执行中');
  list.mark(view.all.find(r=>r.id==='codex:c'));
  assert.ok(!island.recap(at().all,since,base).includes('新完成'));
  for(const limit of [3,5,8]){
    const sheet=new island.State({limit});
    sheet.expand('active',base);
    sheet.away={since,until:base};
    const layout=sheet.layout(view,false,base,800);
    assert.ok(layout.summary && layout.rows.length<=limit);
    assert.ok(sheet.layout(view,false,base,335).height<=335);
    sheet.expand('todo',base,true);
    assert.ok(!sheet.layout(view,false,base,800).summary);
  }
});
test('Active keeps open requests, failures and running tasks, with no per-agent limit',()=>{
  const {add,update,sheet}=harness();
  add('done','Stop');
  add('stopped','Interrupt');
  add('idle','SessionStart');
  add('failed','StopFailure').source='antigravity';
  add('request','PermissionRequest').source='codex';
  add('explicit','PermissionPrompt').source='gemini';
  for(let i=0;i<14;i++) add('task-'+i,'UserPromptSubmit');
  sheet.expand('active',base);
  const first=update(0,false);
  assert.equal(first.layout.active,17);
  assert.equal(first.layout.total,20);
  assert.equal(first.layout.pages,4);
  assert.deepEqual(first.layout.rows.slice(0,3).map(r=>r.id),['explicit','request','failed']);
  sheet.page=2;
  assert.equal(update(120000,false).layout.rows.length,5);
  const quiet=update(120001,false);
  assert.equal(quiet.layout.page,0);
  assert.equal(quiet.layout.count,0);
  assert.deepEqual(quiet.layout.rows.map(r=>r.state),['verify','verify','failed']);
  assert.equal(quiet.view.counts.unknown,15);
  assert.equal(update(1799999).view.active.length,3);
  const later=update(1800000);
  assert.equal(later.view.title,'3');
  assert.equal(later.view.active.length,3);
  assert.equal(later.view.counts.failed,1);
  assert.equal(later.view.all.length,20);
  assert.equal(update(86399999).view.active.length,3);
  assert.equal(update(86400000).layout.total,0);
});
test('Active follows resolution, mute, snooze and fresh work without replaying a notification',()=>{
  const {add,box,sheet,update}=harness();
  const task=add('one');
  const row=update().view.all[0];
  box.mute(row,base,true);
  sheet.expand('active',base);
  assert.equal(update(59999).layout.active,0);
  assert.equal(update(60000).opened,true);
  assert.equal(sheet.tab,'todo');
  assert.equal(update(60001).opened,false);
  box.mute(row,base+60002);
  sheet.expand('active',base+60002);
  assert.equal(update(60003).layout.active,0);
  sheet.expand('all',base+60003);
  assert.equal(update(60004).layout.rows[0].muted,'本次已忽略');
  sheet.expand('active',base+60004);
  task.events.push(event('PostToolUse',61000));
  assert.equal(update(62000).layout.rows[0].state,'busy');
  sheet.detail=task.id;
  task.events.push(event('Stop',63000));
  const finished=update(63000).layout;
  assert.ok(finished.detail && finished.active===0);
  assert.equal(finished.rows[0].state,'done');
  sheet.detail='';
  assert.equal(update(64000).layout.rows.length,0);
  task.events.push(event('UserPromptSubmit',65000));
  assert.equal(update(65000).layout.rows[0].id,task.id);
});
test('Both placements open Active for aggregated views and preserve explicit log selection',()=>{
  for(const readOnly of [true,false]) for(const recent of [false,true]) {
    const {sheet,update,add}=harness();
    add('archive','Stop');
    const {view}=update();
    Object.assign(view,{readOnly,recent});
    sheet.update(view,false,base);
    sheet.hover(true,base);
    sheet.tick(base+300);
    assert.equal(sheet.tab,island.defaultTab(view));
    assert.equal(sheet.layout(view,false,base,720).rows.length,readOnly && !recent?1:0);
    sheet.expand('all',base);
    assert.equal(sheet.layout(view,false,base,720,false).rows[0].id,'archive');
  }
});
test('Menu-only placement survives a preferences reload, independently of reminders',()=>{
  for(const alerts of [false,true]) {
    const prefs=island.preferences({island:false,alerts});
    const sheet=new island.State(JSON.parse(JSON.stringify(prefs)));
    sheet.reset();
    assert.equal(sheet.prefs.island,false);
    assert.equal(sheet.prefs.alerts,alerts);
    sheet.configure();
    const settings=mode=>sheet.layout({all:[]},false,base,800,mode);
    assert.ok(settings().height<settings(true).height);
  }
});
test('Island interrupts only on explicit prompts, masks aliases, and retracts after a result',()=>{
  const {add,sheet,update}=harness();
  add('a','PermissionRequest');add('b','PostToolUseFailure');
  assert.equal(update().opened,false);
  assert.equal(sheet.open,false);
  const source=add('claude:ddff00112233');
  const {opened,layout}=update(2000);
  assert.ok(opened);
  assert.equal(layout.count,1);
  assert.equal(layout.total,3);
  assert.equal(layout.rows[0].name,'会话 · ddff0011');
  assert.ok(!JSON.stringify(layout).includes('private label'));
  assert.equal(update(3000).opened,false);
  sheet.detail=source.id;
  source.events.push(event('PostToolUse',3250));
  assert.equal(update(3500).layout.open,false);
  assert.equal(sheet.detail,'');
  sheet.expand('all',base+3500);
  assert.ok(update(3600).layout.rows.every(r=>r.name.includes('private label')));
});
test('Old, muted, automatically resolved and disabled alerts stay quiet',()=>{
  const {add,sheet,feed,update}=harness();
  add('a');
  const existing=menuModel.snapshot(feed,base,new Inbox());
  assert.equal(sheet.update(existing,true,base),false);
  assert.ok(!sheet.open);
  add('b').events.push(event('PostToolUse'));
  assert.equal(update(1,false).opened,false);
  assert.equal(update(2,true).opened,false);
  assert.equal(update(120001).layout.count,0);
  assert.equal(update(86400001).view.all.length,0);
});
test('Island groups concurrent sessions, withdrawing just the resolved one',()=>{
  const {add,update,sheet}=harness();
  const a=add('a'),b=add('b');
  assert.equal(update().layout.count,2);
  a.events.push(event('PostToolUse',1));
  assert.deepEqual(update(1).layout.rows.map(r=>r.id),['b']);
  b.events.push(event('Stop',2));
  assert.equal(update(2).layout.open,false);
  assert.equal(sheet.ready,false);
});
test('A snoozed prompt that resolves never returns. An expired snooze fires once',()=>{
  const {add,update,box,sheet}=harness();
  const a=add('a');
  add('b');
  for(const row of update().view.all) box.mute(row,base,true);
  a.events.push(event('Stop',1));
  assert.equal(update(59000).layout.open,false);
  const once=update(60000);
  assert.equal(once.opened,true);
  assert.deepEqual(once.layout.rows.map(r=>r.id),['b']);
  assert.equal(update(60001).opened,false);
  box.mute(once.view.all[0],base+61000);
  assert.equal(update(61000).layout.open,false);
  box.restore(once.view.all[0]);
  assert.equal(update(62000).opened,false);
  assert.equal(sheet.ready,true);
});
test('A manual reminder may surface a verification without turning it into an approval',()=>{
  const {add,box,update}=harness();
  add('a','PermissionRequest');
  box.mute(update().view.all[0],base,true);
  const due=update(60001);
  assert.equal(due.opened,true);
  assert.equal(due.layout.rows[0].state,'verify');
  assert.equal(due.view.waiting,0);
  assert.equal(update(66000).opened,false);
});
test('Buttons identify the rendered request and route, not just the session',()=>{
  const {add,update}=harness();
  const row=add('a');
  const first=update().layout.rows[0];
  row.events.push(event('Stop',1),event('UserPromptSubmit',2),event('PermissionPrompt',3));
  const second=update(4);
  assert.notEqual(first.token,second.layout.rows[0].token);
  const r=second.view.all[0];
  assert.notEqual(island.token(r),island.token({...r,route:'orca'}));
  assert.notEqual(island.token(r),island.token({...r,pending:[...r.pending,'other']}));
});
test('Hover waits for intent, holds the list, and collapses on exit or timeout',()=>{
  const {sheet,update,add}=harness();
  sheet.hover(true,base);sheet.tick(base+219);
  assert.ok(!sheet.open);
  sheet.hover(false,base+219);sheet.tick(base+500);
  assert.ok(!sheet.open);
  sheet.hover(true,base+501);sheet.tick(base+721);
  assert.ok(sheet.open && sheet.tab==='active');
  add('a');
  assert.equal(update(800).opened,false);
  assert.equal(sheet.tab,'active');
  sheet.hover(false,base+1000);sheet.tick(base+1699);
  assert.ok(sheet.open);
  sheet.tick(base+1700);
  assert.ok(!sheet.open);
  add('b');update(2000);
  sheet.tick(base+8999);assert.ok(sheet.open);
  sheet.tick(base+9000);assert.ok(!sheet.open);
  assert.equal(update(9999).layout.count,2);
  assert.equal(island.elapsed(base,base+128000),'2 分 08 秒');
});
test('All sessions and a fresh prompt beyond page one stay reachable on a short display',()=>{
  const {add,feed,sheet,update}=harness();
  for(let i=0;i<20;i++) add(String(i));
  update();
  add('new');
  const {view,layout}=update(1000);
  assert.ok(layout.rows.some(r=>r.id==='new'));
  assert.equal(view.hidden,9);
  sheet.expand('all',base+1100);
  const ids=new Set();
  for(let i=0;i<20;i++) {
    sheet.page=i;
    const page=sheet.layout(view,false,base,350);
    assert.ok(page.height<=350);
    page.rows.forEach(r=>ids.add(r.id));
    if(page.page===page.pages-1) break;
  }
  assert.equal(ids.size,21);
  feed.sessions.splice(1);
  const after=update(1500).layout;
  assert.equal(after.page,0);
  assert.equal(after.pages,1);
});

test('Read-only jump stays tied to the button shown, with separate local progress',()=>{
  const key='log:012345abcdef';
  const row={id:'日志 1',state:'busy',ts:1,history:[]};
  const targets={[key]:{type:'codex',binding:'first'}};
  menuModel.bindRoute(row,{},key);
  const plain={...row,token:island.token(row)};
  menuModel.bindRoute(row,targets,key);
  assert.equal(island.accepts(plain,row,'visit',true),false);
  const linked={...row,token:island.token(row)};
  row.ts++;
  assert.ok(island.accepts(linked,row,'visit',true));
  assert.equal(island.accepts(linked,row,'file',true),false);
  row.binding='new';
  assert.equal(island.accepts(linked,row,'visit',true),false);
  assert.ok(island.accepts(linked,row,'progress',true));
  row.history.push({kind:'SessionEnd'});
  menuModel.bindRoute(row,targets,key);
  assert.equal(row.route,'');
  assert.equal(island.accepts(linked,row,'visit',true),false);
});

test('Current Codex uses its exact ID, never a recent, ambiguous or linked file',t=>{
  const {dir,env}=home(t);
  const {locate}=require('./current.cjs');
  const id='12345678-1234-7123-8123-123456789abc';
  env.CODEX_HOME=path.join(dir,'.codex');
  const day=path.join(env.CODEX_HOME,'sessions','2026','01','12');
  fs.mkdirSync(day,{recursive:true});
  const a=path.join(day,'rollout-2026-01-12T10-00-00-'+id+'.jsonl');
  const b=a.replace('T10','T11');
  fs.writeFileSync(a,'');
  fs.writeFileSync(a.replace('9abc','9def'),'');
  assert.throws(()=>locate(env));
  assert.throws(()=>locate({...env,CODEX_THREAD_ID:'../'+id}));
  env.CODEX_THREAD_ID=id;
  assert.equal(locate(env),a);
  fs.writeFileSync(b,'');
  assert.throws(()=>locate(env));
  fs.unlinkSync(a);
  fs.symlinkSync(b,a);
  assert.equal(locate(env),b);
  fs.unlinkSync(b);
  assert.throws(()=>locate(env));
});

test('Recent discovery skips old, linked and ambiguous rollouts and shares the Codex hook identity',t=>{
  const {dir,env}=home(t);
  const {recent}=require('./current.cjs');
  const id='22225678-1234-7123-8123-123456789abc';
  env.CODEX_HOME=path.join(dir,'.codex');
  const root=path.join(env.CODEX_HOME,'sessions','2026','01','12');
  assert.deepEqual(recent(env),[]);
  fs.mkdirSync(root,{recursive:true});
  const file=path.join(root,'rollout-2026-01-12T10-00-00-'+id+'.jsonl');
  const other=s=>file.replace('9abc',s);
  for(const p of [file,other('9def'),other('a000'),file.replace('01-12','01-11')]) fs.writeFileSync(p,'');
  fs.symlinkSync(file,other('aaa1'));
  fs.linkSync(other('a000'),other('a010'));
  fs.utimesSync(other('9def'),new Date(1),new Date(1));
  const key='codex:'+project({session_id:id,hook_event_name:'UserPromptSubmit'}).session;
  assert.deepEqual(recent(env),[{file,key}]);
  fs.writeFileSync(file.replace('T10','T11'),'');
  assert.deepEqual(recent(env),[]);
});

test('Recent discovery hides Guardian and spawned workers, keeps user forks and masks matching hooks',t=>{
  const {dir,cli}=home(t);
  const folder=path.join(dir,'.codex','sessions','2026','01','12');
  fs.mkdirSync(folder,{recursive:true});
  const write=(n,extra)=>{
    const id='22225678-1234-7123-8123-123456789ab'+n;
    const file=path.join(folder,'rollout-2026-01-12T10-00-00-'+id+'.jsonl');
    const payload={id,source:'vscode',originator:'Codex Desktop',...extra};
    fs.writeFileSync(file,JSON.stringify({type:'session_meta',payload})+'\n');
    const signal=project({session_id:id,hook_event_name:'PermissionRequest'},base);
    return {id,file,key:'codex:'+signal.session,signal};
  };
  const main=write(0,{thread_source:'user',forked_from_id:'earlier',title:'Guardian review'});
  const guardian=write(1,{source:{subagent:{other:'guardian'}},parent_thread_id:main.id});
  const worker=write(2,{thread_source:'subagent',agent_nickname:'worker'});
  const cliLog=write(3,{source:'cli'});
  const scan=cli(['recent','--with-hidden-keys']);
  assert.deepEqual(scan.files,cli(['recent']));
  assert.deepEqual(scan.files.map(x=>x.file).sort(),[main.file,cliLog.file].sort());
  assert.deepEqual(scan.hidden.sort(),[guardian.key,worker.key].sort());
  assert.doesNotMatch(JSON.stringify(scan),new RegExp(guardian.id+'|'+worker.id));
  const signals=menuModel.decode([worker.signal,guardian.signal,
    {...worker.signal,kind:'UserPromptSubmit',source:'claude'}].map(e=>JSON.stringify(e)).join('\n'));
  const merged=menuModel.withPeers({sessions:[],hidden:new Set(scan.hidden)},signals,true);
  const view=menuModel.snapshot(merged,base,new Inbox());
  assert.deepEqual(view.all.map(r=>r.source),['claude']);
  assert.equal(view.counts.busy,1);
  assert.equal(view.title,'');
});

test('Selected rollouts hide explicit children without guessing from titles or message contents',()=>{
  const start=JSON.stringify({type:'event_msg',timestamp:new Date(base),payload:{type:'task_started'}});
  const log=p=>JSON.stringify({type:'session_meta',payload:p})+'\n'+start+'\n';
  for(const p of [{source:{subagent:{other:'guardian'}}},{parent_thread_id:'root'},{agent_role:'worker'},
    {thread_source:'guardian_review'},{source:{subagent:{thread_spawn:{}}}}]) {
    assert.equal(menuModel.decode(log(p),false,'log').sessions.length,0);
    assert.equal(menuModel.followTurn([],log(p),'log',false).sessions.length,0);
  }
  assert.equal(menuModel.decode(log({forked_from_id:'root',thread_source:'user'}),false,'Guardian review').sessions.length,1);
  assert.equal(menuModel.decode(start+'\n'+log({agent_role:'worker'}),false,'log').sessions.length,1);
});

test('Codex child hooks stay hidden for the entire session while parent lifecycle events still count',()=>{
  const emit=(session_id,hook_event_name,other={})=>project({session_id,hook_event_name,...other},base);
  const first=emit('worker','UserPromptSubmit',{parent_thread_id:'private-parent',thread_source:'subagent'});
  assert.equal(first.child,true);
  assert.doesNotMatch(JSON.stringify(first),/private-parent/);
  const entries=[first,emit('worker','PermissionRequest'),emit('review','Stop',{thread_source:'guardian_review'}),
    emit('main','UserPromptSubmit'),emit('main','SubagentStart',{agent_id:'worker',agent_role:'worker'}),emit('main','Stop')];
  const snapshot=()=>menuModel.snapshot(menuModel.decode(entries.map(e=>JSON.stringify(e)).join('\n')),base,new Inbox());
  const view=snapshot();
  assert.equal(view.all.length,1);
  assert.equal(view.counts.busy,1);
  assert.equal(view.counts.done,0);
  assert.equal(view.counts.verify,0);
  entries.push(emit('main','SubagentStop',{agent_id:'worker'}));
  assert.equal(snapshot().counts.done,1);
});

test('Only dated Codex home rollouts can match titles, always by full ID',()=>{
  const id='12345678-1234-7123-8123-123456789abc';
  const home='/example/.codex';
  const log=home+'/sessions/2026/01/12/rollout-2026-01-12T10-00-00-'+id+'.jsonl';
  assert.equal(menuModel.logThread(log,home+'/'),id);
  for(const other of [log.replace('/12/','/13/'),log.replace(id,id.slice(-8)),log.replace(home,'/other'),log+'.bak'])
    assert.equal(menuModel.logThread(other,home),'');
  const lines=[{id,thread_name:'first'},{id,thread_name:' second\n\u202e 🔔  title '},
    {id:'abcd'+id.slice(4),thread_name:'wrong session'},{id,message:'ignore me'},null];
  const input=lines.map(x=>JSON.stringify(x)).join('\n')+'\n{"id":"partial';
  const ids=new Set([id]);
  assert.deepEqual([...menuModel.threadTitles(input,ids)],[[id,'second 🔔 title']]);
  assert.equal(menuModel.threadTitles(input+'\n'+JSON.stringify({id,thread_name:'  '}),ids).size,0);
  const long=JSON.stringify({id,thread_name:'🔔'.repeat(100)});
  assert.equal(menuModel.threadTitles(long,ids).get(id),'🔔'.repeat(64));
});

test('Log labels separate same-name sessions without changing identity, history or alerts',()=>{
  const ids=['12345678-1234-7123-8123-123456789abc','12345678-1234-7123-8123-123456789def'];
  const names=ids.map((id,i)=>'日志 '+(i+1)+' · '+id.slice(-8));
  const logIds=new Map(names.map((name,i)=>[name,ids[i]]));
  const now=Date.now(),box=new Inbox(),sheet=new island.State({finish:true});
  const text=JSON.stringify({type:'event_msg',timestamp:new Date(now).toISOString(),payload:{type:'task_started'}});
  const feed=menuModel.combineLogs(names.map(name=>menuModel.decode(text,false,name)));
  const layout=(titles,aliases=new Map())=>{
    const view=menuModel.snapshot(feed,now,box);
    view.readOnly=true;
    menuModel.nameLogs(view.all,logIds,titles,aliases);
    assert.deepEqual(view.added,[]);
    assert.equal(sheet.update(view,true,now),false);
    return sheet.layout(view,false,now,720).rows;
  };
  sheet.expand('all',now);
  const two=layout(new Map(ids.map(id=>[id,'shared'])));
  assert.deepEqual(two.map(r=>r.name),['shared','shared']);
  assert.deepEqual(two.map(r=>r.short).sort(),ids.map(id=>id.slice(-8)));
  assert.ok(ids.every(id=>!JSON.stringify(two).includes(id)));
  sheet.detail=two[0].id;
  const titles=new Map([[logIds.get(sheet.detail),'renamed']]);
  const [renamed]=layout(titles);
  assert.equal(renamed.name,'renamed');
  assert.equal(renamed.token,two[0].token);
  assert.equal(layout(titles,new Map([[sheet.detail,'alias']]))[0].name,'alias');
  assert.equal(layout(new Map())[0].name,sheet.detail);
  assert.equal(layout(titles)[0].name,'renamed');
  assert.deepEqual(feed.sessions.map(s=>s.name),names);
});

test('Current Codex retains turn boundaries, ignores prompt text, hook lookalikes and late completions',()=>{
  let events=[];
  const now=Date.now();
  function tick(type,turn_id='one') {
    const text=JSON.stringify({type:'event_msg',timestamp:new Date(now).toISOString(),
      payload:{type,turn_id,message:'sensitive PermissionPrompt'}})+'\n'+
      JSON.stringify({agentbell:2,source:'claude',session:'123456789abc',kind:'PermissionPrompt',ts:now});
    const feed=menuModel.followTurn(events,text,'current',false);
    assert.equal(feed.sessions[0].source,'codex');
    assert.ok(!JSON.stringify(feed).includes('sensitive'));
    events=feed.sessions[0].events;
    const view=menuModel.snapshot(feed,now,new Inbox());
    assert.equal(view.counts.wait,0);
    return view.all[0]?.state;
  }
  assert.equal(tick('task_started'),'busy');
  assert.equal(tick('item_completed'),'busy');
  assert.equal(tick('turn_complete'),'done');
  assert.equal(tick('token_count'),'done');
  assert.equal(tick('turn_started','two'),'busy');
  assert.equal(tick('task_complete'),'busy');
  assert.equal(tick('task_complete','two'),'done');
});

test('The cat and running count flank the notch and the top edge ignores the Dock',()=>{
  const frame={origin:{x:0,y:0},size:{width:1512,height:982}};
  const left={origin:{x:0,y:950},size:{width:663,height:32}};
  const right={origin:{x:848,y:950},size:{width:664,height:32}};
  const g=island.geometry(frame,32,left,right);
  assert.equal(g.top,982);
  assert.equal(g.band,33);
  assert.equal(g.center,755.5);
  assert.equal(g.compact,225);
  for(const [running,width] of [[0,20],[1,20],[9,20],[10,28],[88,28],[888,36]]) {
    const strip=island.geometry(frame,32,left,right,running);
    assert.equal(strip.catWidth,20);
    assert.equal(strip.countWidth,width);
    assert.equal(strip.compactX+strip.catWidth,663);
    assert.equal(strip.compactX+strip.compact-strip.countWidth,848);
    assert.equal(strip.center,g.center);
  }
  assert.ok(g.expanded>g.compact);
  const flat=island.geometry({origin:{x:-1600,y:-90},size:{width:1600,height:900}},0);
  assert.equal(flat.gap,0);
  assert.equal(flat.compact,40);
  assert.equal(flat.compactX+flat.compact/2,flat.center);
  assert.equal(flat.center,-800);
  assert.equal(flat.top,810);
});
test('Menu-only panel anchors below the cat and keeps its edges on the visible display',()=>{
  const screen={origin:{x:0,y:87},size:{width:1512,height:862}};
  const item={origin:{x:893,y:949},size:{width:52,height:33}};
  const g=island.menuGeometry(screen,item);
  assert.equal(g.top,944);
  assert.equal(g.x+g.expanded/2,919);
  screen.origin.x=-1512;
  item.origin.x=-1511;
  assert.equal(island.menuGeometry(screen,item).x,-1504);
  item.origin.x=-53;
  const edge=island.menuGeometry(screen,item);
  assert.equal(edge.x+edge.expanded,-8);
  item.origin.y=-22;
  assert.equal(island.menuGeometry(screen,item).top,944);
});
test('All pages are reachable from the menu and inspecting a card preserves its list page',()=>{
  const {sheet,add,update}=harness();
  for(let i=0;i<19;i++) add('log-'+i,'UserPromptSubmit');
  sheet.expand('all',base);
  sheet.page=3;
  const last=update().layout;
  assert.equal(last.rows.length,4);
  assert.equal(last.total,19);
  sheet.detail=last.rows[0].id;
  const detail=update().layout;
  assert.equal(detail.page,0);
  assert.equal(detail.pages,1);
  assert.equal(detail.rows[0].id,last.rows[0].id);
  sheet.detail='';
  assert.equal(update().layout.page,3);
});
test('Preferences ignore unrecognized data and survive source changes',()=>{
  const sheet=new island.State({delay:15,hover:false,motion:false,finish:true,secret:'ignore'});
  sheet.reset();
  assert.deepEqual(sheet.prefs,{delay:15,hover:false,motion:false,finish:true,island:true,alerts:true,titles:true,
    idle:15,keep:120,limit:5});
  assert.equal(island.preferences({titles:false}).titles,false);
  assert.deepEqual(island.preferences({delay:-10,hover:'no',finish:'yes'}),island.preferences());
  sheet.hover(true,base);
  sheet.tick(base+999);
  assert.equal(sheet.open,false);
  sheet.hover(false,base+1200);
  sheet.expand('all',base+1500);
  sheet.tick(base+16499);assert.ok(sheet.open);
  sheet.tick(base+16500);assert.equal(sheet.open,false);
  sheet.prefs.delay=0;sheet.expand('all',base);
  sheet.hover(false,base);sheet.tick(base+99999);
  assert.ok(sheet.open && !sheet.due);
});
test('Settings stay in place while alerts and pointer transitions arrive',()=>{
  const {sheet,add,update}=harness();
  sheet.configure();
  sheet.hover(false,base);
  add('a');
  assert.equal(update(500).opened,false);
  sheet.tick(base+99999);
  const layout=update(99999).layout;
  assert.ok(layout.settings && layout.open && sheet.ready);
  sheet.collapse();
  sheet.hover(true,base+100000);
  sheet.tick(base+100300);
  assert.ok(!sheet.settings && sheet.tab==='active' && sheet.ready);
});
test('Optional completion expansion requires a live running to completed transition',()=>{
  const sheet=new island.State();
  const tick=(state,kind='task_complete')=>sheet.update({readOnly:true,added:[],
    all:[{id:'x',state,history:[{kind}]}]},false,base);
  tick('busy');
  assert.equal(tick('done'),false);
  sheet.prefs.finish=true;
  assert.equal(tick('done'),false);
  tick('busy');
  assert.equal(tick('interrupted','turn_aborted'),false);
  tick('busy');
  assert.equal(tick('done'),true);
  assert.ok(sheet.open && sheet.tab==='all' && !sheet.ready);
  sheet.collapse();
  assert.equal(tick('done'),false);
  tick('busy');sheet.reset();
  assert.equal(tick('done'),false);
});

test('Interrupt retracts prompts and snoozes immediately without issuing a second alert',()=>{
  const {add,sheet,box,update}=harness();
  const a=add('a'), b=add('b');
  const both=update(1000);
  assert.deepEqual(both.view.added,['a','b']);
  box.mute(both.view.all[1],base+1100,true);
  a.events.push(event('Interrupt',1500));
  b.events.push(event('Interrupt',1600));
  const closed=update(2000);
  assert.equal(closed.view.counts.interrupted,2);
  assert.equal(closed.view.title,'');
  assert.equal(closed.view.symbol,'stop.circle');
  assert.equal(sheet.open,false);
  assert.equal(box.unread.size,0);
  assert.deepEqual(update(63000).view.added,[]);
  a.events.push(event('UserPromptSubmit',65000),event('PermissionPrompt',66000));
  assert.deepEqual(update(67000).view.added,['a']);
});
test('A late cleanup cannot rewrite the interruption or extend its lifetime',()=>{
  const events=[event('UserPromptSubmit'),event('PostToolUseFailure',800),
    event('Interrupt',1000),event('Interrupt',2000),event('Stop',3000),event('SessionEnd',4000)];
  const r=state(events,5000);
  assert.equal(r.state,'interrupted');
  assert.equal(r.ts,base+1000);
  assert.equal(state([event('StopFailure'),event('Interrupt')]).state,'failed');
  const feed={sessions:[{id:'c',source:'claude',events}]};
  assert.equal(menuModel.snapshot(feed,base+1000+86400000,new Inbox()).all.length,0);
});
test('Interrupt with an active child keeps the parent outcome visible and scoped to its turn',()=>{
  const events=[event('UserPromptSubmit',0,{turn:'a'}),event('SubagentStart',100,{agent:'x'}),
    event('Interrupt',300,{turn:'a'})];
  const parent=state(events,500);
  assert.equal(parent.state,'interrupted');
  assert.match(parent.reason,/1 个子任务/);
  const afterChild=state([...events,event('SubagentStop',400,{agent:'x'})],500);
  assert.equal(afterChild.state,'interrupted');
  assert.doesNotMatch(afterChild.reason,/子任务/);
  events.push(event('UserPromptSubmit',1000,{turn:'b'}),event('Interrupt',1500,{turn:'a'}),
    event('SessionEnd',1800,{turn:'a'}));
  assert.equal(state(events,2000).state,'busy');
  assert.equal(state([...events,event('Stop',2100,{turn:'b'})],2300).state,'done');
});
test('Structured interruption signals work for v1, v2 and Codex rollouts only',()=>{
  for(const source of ['claude','codex']) {
    const e=project({session_id:'demo',hook_event_name:'Interrupt',prompt:'not for display'},base,source);
    for(const v of source==='codex'?[1,2]:[2]) {
      const raw=JSON.stringify({...e,agentbell:v});
      const row=menuModel.snapshot(menuModel.decode(raw),base,new Inbox()).all[0];
      assert.equal(row.state,'interrupted');
      assert.equal(row.source,source);
      assert.doesNotMatch(JSON.stringify(row),/not for display/);
    }
  }
  const fake=JSON.stringify({agentbell:2,source:'gemini',session:'abcdef012345',kind:'Interrupt',ts:base});
  assert.equal(parse(fake).groups.size,0);
  assert.equal(state([event('SessionEnd')]).state,'done');
});
test('Live log timeline retains the start, freezes at abort and isolates the next turn',()=>{
  const sheet=new island.State({finish:true}), inbox=new Inbox();
  let previous=[];
  function observe(kind,dt,turn='one'){
    const text=JSON.stringify({type:'event_msg',timestamp:new Date(base+dt).toISOString(),
      payload:{type:kind,turn_id:turn,reason:'private stop reason'}});
    const feed=menuModel.followTurn(previous,text,'current',false);
    previous=feed.sessions[0].events;
    const view=menuModel.snapshot(feed,base+dt,inbox);
    view.readOnly=true;
    const expanded=sheet.update(view,false,base+dt);
    return {view,expanded};
  }
  observe('turn_started',0);
  for(let i=1;i<12;i++) observe('item_completed',i*1000);
  observe('turn_aborted',12000);
  const aborted=observe('token_count',18000);
  assert.ok(!aborted.expanded && !sheet.open);
  sheet.expand('all',base+19000);
  sheet.detail='current';
  const details=sheet.layout(aborted.view,false,base+60000,600);
  assert.equal(details.rows[0].duration,'用时 12 秒');
  assert.deepEqual(details.timeline.map(t=>t.name),['本轮开始','最近进度','本轮中断']);
  assert.doesNotMatch(JSON.stringify(details),/private stop reason/);
  sheet.collapse();
  observe('task_started',62000,'two');
  const late=observe('turn_aborted',63000,'one');
  assert.equal(late.view.all[0].state,'busy');
  assert.deepEqual(late.view.all[0].progress,{start:base+62000});
  assert.ok(observe('task_complete',65500,'two').expanded);
});

const sampleId='12345678-1234-7123-8123-123456789abc';
const otherId='12345678-1234-7123-8123-123456789def';
function metadataFixture(t) {
  const h=home(t),id=sampleId;
  const write=(file,...items)=>{
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,items.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('\n')+'\n');
  };
  const codex=path.join(h.dir,'.codex','session_index.jsonl');
  const claude=path.join(h.dir,'.claude','projects','private-project',id+'.jsonl');
  const gemini=path.join(h.dir,'.gemini','tmp','private-project','chats','session-2026-01-01T00-00-12345678.jsonl');
  const app=path.join(h.dir,'.gemini','antigravity-ide');
  const log=path.join(app,'brain',id,'.system_generated','logs','transcript.jsonl');
  const send=(source,extra={})=>{
    const input=source==='antigravity'?{conversationId:id,hookEventName:'SessionStart',transcriptPath:log}:
      {session_id:id,hook_event_name:source==='codex'?'UserPromptSubmit':'SessionStart',transcript_path:{claude,gemini}[source]};
    h.run('hook.cjs',['--source',source],JSON.stringify({...input,prompt:'private-prompt',lastUserInput:'private-prompt',...extra}));
    return source+':'+require('./adapters.cjs').hash(id);
  };
  const titles=()=>h.cli(['targets','--titles']);
  return {...h,id,codex,claude,gemini,app,log,write,send,titles};
}

test('Mixed hook names are local, opt-in on the bridge and independent of routing',t=>{
  const {dir,id,env,write,send,cli,titles,codex,claude,gemini}=metadataFixture(t);
  env.ORCA_TERMINAL_HANDLE='term_test';
  write(codex,{id,thread_name:'Codex label'});
  write(claude,{sessionId:id,type:'ai-title',aiTitle:'Auto name'},
    {sessionId:id,type:'custom-title',customTitle:'My name'},
    {sessionId:otherId,type:'custom-title',customTitle:'Wrong'},
    {sessionId:id,type:'ai-title',aiTitle:'Later automatic name'});
  write(gemini,{sessionId:id},{type:'user',content:'private-prompt',summary:'nested'},
    {$set:{summary:'Gemini summary'}},'{"$set":');
  const c=send('codex'),a=send('claude'),g=send('gemini');
  const result=titles();
  assert.equal(result[c].title,'Codex label');
  assert.equal(result[a].title,'My name');
  assert.equal(result[g].title,'Gemini summary');
  assert.equal(result[g].summary,true);
  assert.equal(result[c].type,''); // shared terminal must remain ambiguous
  assert.ok(!JSON.stringify(result).includes(id));
  assert.doesNotMatch(JSON.stringify(cli(['targets'])),/title|summary/i);
  const folder=path.join(dir,'.agentbell');
  assert.doesNotMatch(fs.readFileSync(path.join(folder,'signals.jsonl'),'utf8'),/private-|12345678|label|My name|summary/i);
  const target=path.join(folder,'targets',a+'.json');
  assert.equal(fs.statSync(target).mode&0o077,0);
  assert.doesNotMatch(fs.readFileSync(target,'utf8'),/private-|My name/);
  write(claude,{sessionId:id,type:'ai-title',aiTitle:'Changed\nname'});
  assert.equal(titles()[a].title,'Changed name');
  send('claude',{hook_event_name:'SessionEnd'});
  assert.equal(titles()[a],undefined);
});

test('Claude title metadata never comes from prompts or unrelated files',t=>{
  const {dir,id,write,send,titles,claude}=metadataFixture(t);
  const secret=path.join(dir,'outside.jsonl');
  write(secret,{type:'custom-title',sessionId:id,customTitle:'Not a match'});
  const key=send('claude',{transcript_path:secret});
  assert.equal(titles()[key].title,undefined);
  fs.mkdirSync(path.dirname(claude),{recursive:true});
  fs.symlinkSync(secret,claude);
  send('claude');
  assert.equal(titles()[key].title,undefined);
  fs.unlinkSync(claude);
  write(claude,{sessionId:id,type:'user',customTitle:'Wrong',message:{type:'custom-title',customTitle:'Wrong'}});
  assert.equal(titles()[key].title,undefined);
  send('claude',{session_title:'Explicit name'});
  send('claude',{hook_event_name:'PreToolUse',session_title:'Wrong'});
  assert.equal(titles()[key].title,'Explicit name');
  write(claude,{type:'custom-title',sessionId:id,customTitle:'Updated'});
  assert.equal(titles()[key].title,'Updated');
});

test('Gemini requires the complete header ID and never presents a prompt as a summary',t=>{
  const {id,write,gemini,send,titles}=metadataFixture(t);
  write(gemini,{sessionId:otherId,summary:'Incorrect match'});
  const key=send('gemini');
  assert.equal(titles()[key].title,undefined);
  write(gemini,{sessionId:id},{type:'user',summary:'Wrong',content:'private-prompt'});
  assert.equal(titles()[key].title,undefined);
  write(gemini,{sessionId:id,summary:'Old'},{$set:{sessionId:otherId,summary:'Wrong'}});
  assert.equal(titles()[key].title,undefined);
  const json=gemini.slice(0,-1);
  write(json,{sessionId:id,summary:'Earlier format',messages:[{content:'private-prompt'}]});
  send('gemini',{transcript_path:json});
  assert.equal(titles()[key].title,'Earlier format');
  write(json,{sessionId:id,messages:[{summary:'Wrong'}]});
  assert.equal(titles()[key].title,undefined);
});

test('Antigravity queries only the matching app and conversation, never preview or parent',
  {skip:!fs.existsSync('/usr/bin/sqlite3')},t=>{
    const {id,send,titles,app,log}=metadataFixture(t);
    const db=path.join(app,'conversation_summaries.db');
    fs.mkdirSync(app,{recursive:true});
    const sql=input=>assert.equal(spawnSync('/usr/bin/sqlite3',['-batch','-init','/dev/null',db],{input}).status,0);
    sql("CREATE TABLE conversation_summaries(conversation_id TEXT PRIMARY KEY,title TEXT,preview TEXT);"+
      "INSERT INTO conversation_summaries VALUES('"+id+"','IDE name','private-preview'),('"+otherId+"','Parent','private-preview');");
    const before=fs.readFileSync(db);
    const key=send('antigravity',{rootConversationId:otherId});
    assert.equal(titles()[key].title,'IDE name');
    assert.deepEqual(fs.readFileSync(db),before);
    sql("UPDATE conversation_summaries SET title='' WHERE conversation_id='"+id+"';");
    assert.equal(titles()[key].title,undefined);
    send('antigravity',{transcriptPath:log.replace(id,otherId)});
    assert.equal(titles()[key].title,undefined);
    assert.doesNotMatch(JSON.stringify(titles()),/Parent|private-/);
  });

test('A deliberate view shows names and short IDs, automatic prompts and privacy mode mask them',()=>{
  const {sheet,add,update}=harness(),id='claude:aaaabbbbcccc';
  add(id);
  const {view}=update(100);
  const target={[id]:{title:'Private name',label:'Project',type:'iterm'}};
  const layout=()=>sheet.layout(view,false,base+100,720).rows[0];
  const aliases=new Map();
  menuModel.nameHooks(view.all,target,aliases,true);
  assert.equal(layout().name,'会话 · aaaabbbb');
  assert.equal(layout().short,undefined);
  sheet.expand('todo',base+100);
  assert.equal(layout().name,'Private name');
  assert.equal(layout().short,'aaaabbbb');
  const token=layout().token;
  aliases.set(id,'Personal alias');
  menuModel.nameHooks(view.all,target,aliases,true);
  assert.equal(layout().name,'Personal alias');
  menuModel.nameHooks(view.all,target,aliases,false);
  assert.equal(layout().name,'会话 · aaaabbbb');
  assert.equal(layout().short,undefined);
  assert.equal(layout().token,token);
  assert.equal(layout().route,'iterm');
});

test('Claude installs SessionStart but automatic compaction never resets a live request',t=>{
  const {dir,change}=home(t);
  change(['setup','--source','claude']);
  const hooks=JSON.parse(fs.readFileSync(path.join(dir,'.claude','settings.json'),'utf8')).hooks;
  assert.equal(hooks.SessionStart.length,1);
  const event={hook_event_name:'SessionStart',source:'compact',session_id:sampleId};
  assert.equal(project(event,Date.now(),'claude'),null);
});

test('The dashboard and native panel ship a local icon for each supported agent',()=>{
  const {providers}=require('./engine.js');
  for(const id of [...Object.keys(providers),'agentbell','left','right']) {
    const name=providers[id]?.icon||id;
    const image=fs.readFileSync(path.join(__dirname,'icons',name+'.png'));
    assert.equal(image.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.ok(image.readUInt32BE(16)>=96);
    assert.equal(image.readUInt32BE(16),image.readUInt32BE(20));
  }
});

test('Mixing selected logs with other hosts excludes Codex hooks without changing the feed',()=>{
  const log={id:'selected',source:'codex',name:'log',events:[event('task_started')]};
  const hooks=['codex','claude','gemini','antigravity'].map(source=>(
    {id:source+':123456789abc',name:'session',source,events:[event(source==='claude'?'PermissionPrompt':'PreToolUse')]}
  ));
  const logs={sessions:[log],note:'progress'},signals={sessions:hooks,note:''};
  const mixed=menuModel.withPeers(logs,signals);
  const view=menuModel.snapshot(mixed,base,new Inbox());
  assert.equal(view.all.length,4);
  assert.deepEqual(view.all.filter(r=>r.source==='codex').map(r=>r.id),['selected']);
  assert.equal(view.counts.wait,1);
  assert.equal(logs.sessions.length,1);
  assert.equal(signals.sessions.length,4);
  assert.equal(menuModel.withPeers(logs,{sessions:[],note:'offline'}).sessions[0],log);
});

test('Recent view deduplicates only matching Codex rollouts and preserves hook-only tasks',()=>{
  const id='codex:0123456789ab';
  const log={id,source:'codex',name:'first',events:[event('task_started')]};
  const hooks=[{...log,events:[event('Stop')]},{...log,id:'codex:000012340000'},
    {...log,id:'claude:0123456789ab',source:'claude',events:[event('PermissionPrompt')]}];
  const mixed=menuModel.withPeers({sessions:[log]},{sessions:hooks},true);
  const view=menuModel.snapshot(mixed,base,new Inbox());
  assert.equal(view.all.length,3);
  assert.equal(view.counts.busy,2);
  assert.equal(view.counts.wait,1);
  assert.equal(view.counts.done,0);
  assert.equal(hooks.length,3);
});
function paired(logEvents,hookEvents) {
  const row={id:'codex:0123456789ab',source:'codex',name:'chosen'};
  const log={...row,events:logEvents};
  const signal={...row,events:hookEvents};
  const both=menuModel.withPeers({sessions:[log]},{sessions:[signal]},true);
  const view=menuModel.snapshot(both,base,new Inbox());
  assert.equal(view.all.length,1);
  assert.deepEqual(view.added,[]);
  assert.equal(log.hooks,undefined);
  return view;
}
test('A newer Codex stop or unresolved request beats stale progress in Recent',()=>{
  const started=event('task_started',-15000), end=event('task_complete',-14000);
  const done=paired([started],[event('Stop',-2000)]);
  assert.equal(done.counts.done,1);
  assert.equal(done.active.length,0);
  assert.deepEqual(done.all[0].progress,{start:started.ts,end:base-2000});
  const request=event('PermissionRequest',-2000);
  const pending=paired([started,end],[request]);
  assert.equal(pending.active[0].state,'verify');
  assert.equal(pending.active[0].progress,undefined);
  assert.equal(paired([started,event('token_count',-1000)],[request]).counts.verify,1);
  assert.equal(paired([started,event('task_complete',-500)],[request]).active.length,0);
  assert.equal(paired([started,end],[event('UserPromptSubmit',-400)]).counts.busy,1);
  assert.equal(paired([started],[event('Stop',31000)]).counts.busy,1);
  assert.equal(paired([started],[event('Stop',-16000)]).counts.busy,1);
});
test('Raw rollout and pseudonymous hook turns agree before accepting a late terminal event',()=>{
  const started=event('task_started',-3000,{turn:'sample-turn'});
  const hook=(kind,turn,dt)=>project({hook_event_name:kind,session_id:'sample',turn_id:turn},base+dt);
  const stale=hook('Stop','older-turn',-500);
  assert.equal(paired([started],[stale]).counts.busy,1);
  assert.equal(paired([started],[hook('Stop','sample-turn',-500)]).counts.done,1);
  const usage=event('token_count',-100);
  assert.equal(paired([started,usage],[hook('Stop','sample-turn',-500)]).counts.done,1);
  assert.equal(paired([started,usage],[stale]).counts.busy,1);
  assert.equal(paired([started],[hook('Interrupt','sample-turn',-500)]).counts.interrupted,1);
  assert.equal(paired([started],[hook('PermissionRequest','older-turn',-500)]).counts.busy,1);
  assert.equal(paired([started],[hook('UserPromptSubmit','older-turn',-5000),stale]).counts.busy,1);
  assert.equal(paired([started],[hook('UserPromptSubmit','new-turn',-700),hook('Stop','new-turn',-500)]).counts.done,1);
});
test('A closed session retains a previously seen title in the view but never a return target',()=>{
  const seen=new Map(),id='claude:0123456789ab';
  const paint=(kind,target,show=true)=>{
    const row={id,name:'anonymous',history:[{kind}]};
    menuModel.nameHooks([row],{[id]:target},new Map(),show,seen);
    return row;
  };
  const live={title:'Local name',type:'orca'};
  assert.equal(paint('UserPromptSubmit',live).route,'orca');
  assert.deepEqual([...seen.values()],['Local name']);
  assert.equal(paint('SessionEnd').name,'Local name');
  assert.equal(paint('SessionEnd',live).route,'');
  assert.equal(paint('SessionStart').name,'anonymous');
  paint('Stop',live);
  assert.equal(paint('SessionEnd',undefined,false).name,'会话 · 01234567');
  assert.equal(seen.size,0);
  paint('Stop',live);
  menuModel.nameHooks([],{},new Map(),true,seen);
  assert.equal(seen.size,0);
});

test('The closed strip counts only running sessions across all pages and never shows a name',()=>{
  const sheet=new island.State();
  const view={all:['wait','verify','failed','interrupted','done','unknown'].map(state=>({name:'private',state}))};
  const strip=()=>sheet.layout(view,false,base,720);
  assert.deepEqual(strip(),{open:false,count:1,running:0});
  for(let i=0;i<15;i++) view.all.push({state:'busy',name:'private'});
  assert.deepEqual(strip(),{open:false,count:1,running:15});
  view.all.at(-1).state='done';
  assert.equal(strip().running,14);
  assert.equal(sheet.open,false);
});

for(const source of ['trae','trae-cn']) {
  test(source+' preserves existing hooks, version and bytes, rejects stale apply',t=>{
    const {dir,cli,change}=home(t),p=path.join(dir,'.'+source,'hooks.json');
    const setup=['setup','--source',source],undo=['uninstall','--source',source];
    fs.mkdirSync(path.dirname(p));
    const other={matcher:'*',hooks:[{command:'orca-existing',type:'command'}]};
    const original=JSON.stringify({version:1,hooks:{Stop:[other]},theme:'local'});
    fs.writeFileSync(p,original);
    const preview=cli(setup);
    fs.appendFileSync(p,'\n');
    cli([...setup,'--apply',preview.token],false);
    change(setup);
    const data=JSON.parse(fs.readFileSync(p,'utf8'));
    assert.deepEqual(data.hooks.Stop[0],other);
    assert.equal(data.version,1);
    assert.equal(data.hooks.Stop.length,2);
    assert.match(data.hooks.Notification[0].matcher,/browser_interaction/);
    assert.equal(cli(setup).changed,false);
    change(undo);
    assert.equal(fs.readFileSync(p,'utf8'),original+'\n');
    fs.writeFileSync(p,'{"version":2}');
    cli(setup,false);
    fs.unlinkSync(p);
    change(setup);
    change(undo);
    assert.equal(fs.existsSync(p),false);
  });
  test(source+' filters notification types and payloads and clears only matching requests',t=>{
    const {dir,run}=home(t);
    const signal=(hook_event_name,notification_type,tool_use_id='a')=>{
      const data={hook_event_name,session_id:'secret',notification_type,tool_use_id,
        prompt:'secret',message:'secret',tool_result:'secret',tool_input:{password:'secret'}};
      assert.equal(run('hook.cjs',['--source',source],JSON.stringify(data)),'');
    };
    signal('UserPromptSubmit');
    signal('Notification','irrelevant');
    for(const [name,id] of [['permission_prompt','a'],['ask_user_question','b'],['document_review','c'],['browser_interaction','d']])
      signal('Notification',name,id);
    const feed=fs.readFileSync(path.join(dir,'.agentbell/signals.jsonl'),'utf8');
    assert.doesNotMatch(feed,/secret|password|tool_result/);
    const events=[...parse(feed).groups.values()][0];
    assert.deepEqual(events.map(e=>e.kind),['UserPromptSubmit','PermissionPrompt','InputPrompt','ReviewPrompt','BrowserPrompt']);
    const end=id=>project({hook_event_name:'PostToolUse',tool_use_id:id,session_id:'secret'},Date.now(),source);
    for(const [i,prompt] of ['PermissionPrompt','InputPrompt','ReviewPrompt','BrowserPrompt'].entries()){
      const row=classify(events,Date.now());
      assert.equal(row.state,'wait');
      assert.equal(row.prompt,prompt);
      assert.equal(row.pending.length,4-i);
      events.push(end('abcd'[i]));
    }
    assert.equal(classify([...events,events[1]],Date.now()).state,'busy');
    const noId={...events[1],call:''};
    assert.equal(classify([noId,end('other')],Date.now()).state,'verify');
    assert.equal(classify([events[1],end('other')],Date.now()).state,'wait');
    assert.equal(classify([events[1],end('')],Date.now()).state,'verify');
    const idle=project({hook_event_name:'Notification',notification_type:'idle_prompt',session_id:'secret'},Date.now(),source);
    assert.equal(classify([...events,idle],Date.now()).state,'done');
  });
}

test('Antigravity reports surface and child metadata without raw ancestry or premature completion',()=>{
  const meta={transcriptPath:'/hidden/antigravity-ide/brain/same/log',rootConversationId:'private-root'};
  const begin=ag('PreInvocation',meta);
  const child=ag('Stop',{...meta,fullyIdle:false,terminationReason:'MAX_INVOCATIONS'});
  assert.equal(begin.child,true);
  assert.equal(state([begin,child]).state,'busy');
  assert.doesNotMatch(JSON.stringify([begin,child]),/private-root|hidden|same/);
  const rows=[begin,child,ag('PreInvocation'),ag('PreInvocation',{conversationId:'root',rootConversationId:'root'})];
  const view=menuModel.snapshot(menuModel.decode(rows.map(x=>JSON.stringify(x)).join('\n')),base,new Inbox());
  assert.deepEqual(view.all.map(row=>row.id),['antigravity:'+rows.at(-1).session]);
  assert.equal(view.counts.busy,1);
  assert.equal(ag('PreInvocation',{artifactDirectoryPath:'/antigravity/brain/abc'}).surface,'app');
  assert.equal(ag('PreInvocation',{transcriptPath:'/antigravity-cli/brain/abc/log'}).surface,'cli');
  for(const terminationReason of ['MAX_INVOCATIONS','MAX_TOKEN_BUDGET_EXCEEDED','MAX_FORCED_INVOCATIONS']) {
    const result=state([begin,ag('Stop',{...meta,fullyIdle:true,terminationReason})]);
    assert.equal(result.state,'failed');
    assert.match(result.reason,/上限/);
  }
});

test('Pi command dialogs work before and between turns without inventing activity or a second completion',()=>{
  const check=(...names)=>classify(names.map((kind,i)=>({source:'pi',kind,ts:base+i})),base+100);
  const opened=['SessionStart','InputPrompt'];
  assert.equal(check(...opened).state,'wait');
  assert.equal(check(...opened,'ElicitationResult').state,'unknown');
  const stopped=['UserPromptSubmit','Stop'];
  assert.equal(check(...stopped,'InputPrompt').state,'wait');
  const restored=check(...stopped,'InputPrompt','ElicitationResult');
  assert.equal(restored.state,'done');
  assert.equal(restored.ts,base+1);
  assert.equal(check(...stopped,'SessionEnd','InputPrompt').state,'done');
});

test('Pi listens for blocking UI prompts and final settlement, without ingesting text',()=>{
  const handlers={},events=[];
  const ctx={sessionManager:{getSessionId:()=> 'sensitive-id',getSessionName:()=> 'My project'}};
  require('./pi.cjs').register({on:(name,fn)=>{handlers[name]=fn;}},{},(e,input)=>{
    assert.equal(input.session_title,'My project');
    assert.doesNotMatch(JSON.stringify([e,input]),/sensitive-answer|secret-prompt/);
    events.push(e);
  });
  const send=(name,data={})=>handlers[name]({type:name,title:'secret-prompt',result:'sensitive-answer',...data},ctx);
  send('session_start');
  send('agent_start');
  send('tool_execution_start',{toolCallId:'one',toolName:'read'});
  assert.equal(handlers.agent_end,undefined);
  send('ui_prompt_start');
  assert.equal(classify(events,Date.now()).state,'wait');
  send('ui_prompt_end');
  assert.equal(classify(events,Date.now()).state,'busy');
  send('tool_execution_end',{toolCallId:'one',isError:true});
  assert.equal(classify(events,Date.now()).state,'failed');
  send('agent_start');
  send('turn_end',{message:{stopReason:'error',text:'secret-prompt'}});
  send('agent_settled');
  assert.equal(classify(events,Date.now()).state,'failed');
  send('agent_start');
  send('agent_settled',{aborted:true});
  assert.equal(classify(events,Date.now()).state,'interrupted');
  send('agent_start');
  send('agent_settled');
  send('session_shutdown');
  assert.equal(classify(events,Date.now()).state,'done');
  assert.doesNotMatch(JSON.stringify(events),/sensitive-id|My project/);
});
for(const [source,file] of [['pi','.pi/agent/extensions/agentbell.js'],['gemini-app','.agentbell/gemini-desktop.json']]){
  test(source+' needs explicit preview, avoids adoption and preserves user edits',t=>{
    const {dir,cli,change}=home(t),p=path.join(dir,file);
    const setup=['setup','--source',source],undo=['uninstall','--source',source];
    assert.equal(cli(['doctor','--source',source])[0].active,false);
    const preview=cli(setup);
    assert.equal(fs.existsSync(p),false);
    fs.mkdirSync(path.dirname(p),{recursive:true,mode:0o700});
    fs.writeFileSync(p,'private edit');
    cli([...setup,'--apply',preview.token],false);
    cli(undo,false);
    assert.equal(fs.readFileSync(p,'utf8'),'private edit');
    fs.unlinkSync(p);
    change(setup);
    assert.equal(cli(setup).changed,false);
    assert.equal(fs.statSync(p).mode & 0o077,0);
    assert.equal(cli(['doctor','--source',source])[0].active,true);
    const owned=fs.readFileSync(p,'utf8');
    fs.appendFileSync(p,'edited');
    cli(undo,false);
    assert.equal(fs.readFileSync(p,'utf8'),owned+'edited');
    fs.writeFileSync(p,owned);
    change(undo);
    assert.ok(!fs.existsSync(p));
  });
}
test('Gemini Desktop reads only structural attributes and a known generation control',()=>{
  const desktop=require('./desktop.js'),read=(item,key)=>{
    assert.ok(['AXRole','AXIdentifier','AXChildren'].includes(key));
    return item[key];
  };
  const stop={AXRole:'AXButton',AXIdentifier:'stop_button'};
  const root=[{AXRole:'AXWindow',AXChildren:[{AXRole:'AXGroup',AXChildren:[stop]}]}];
  assert.ok(desktop.generating(root,read));
  assert.ok(!desktop.generating([{AXRole:'AXTextArea',AXChildren:[stop]}],read));
  assert.ok(!desktop.generating([{AXRole:'AXButton',AXDescription:'Stop'}],read));
  assert.deepEqual(desktop.probe(false,assert.fail),{status:''});
  const app=()=>({processIdentifier:42});
  assert.match(desktop.probe(true,app,()=>false,assert.fail).status,/辅助功能/);
  assert.equal(desktop.probe(true,app,()=>true,()=>false).pid,undefined);
  assert.equal(desktop.probe(true,app,()=>true,()=>true).pid,42);
  assert.equal(parse(JSON.stringify({agentbell:2,source:'gemini-app',session:'abcdef012345',kind:'Stop',ts:base})).groups.size,0);
});
test('App-only activation refuses crossed hosts, changed processes and stale shutdown',()=>{
  const desktop=require('./desktop.js');
  for(const [source,key] of [['antigravity','antigravity-ide'],['antigravity','antigravity'],['trae-cn','trae-cn'],['trae','trae'],['gemini-app','gemini-app']]){
    const row={id:source+':test',source,history:[{kind:'SessionStart'}]};
    desktop.attach(row,'fake',assert.fail);
    desktop.attach(row,source==='antigravity'?'gemini-app':'antigravity',assert.fail);
    assert.equal(row.route,undefined);
    const app=()=>({processIdentifier:42,activateWithOptions:()=>true});
    desktop.attach(row,key,app);
    assert.equal(row.route,'app');
    assert.equal(desktop.activate(row,()=>({processIdentifier:13,activateWithOptions:assert.fail})),false);
    assert.ok(desktop.activate(row,app));
    const closed={source,history:[{kind:'SessionEnd'}]};
    desktop.attach(closed,key,assert.fail);
    assert.ok(!closed.route);
  }
});

test('Generic hook isolates adapters and maps only allowlisted scalar metadata',t=>{
  const {dir,run}=home(t);
  const input={session_id:'secret-id',session:{id:'secret-id'},event:'approval.shown',
    hook_event_name:'PermissionPrompt',call:{id:'sensitive'},source:'codex',prompt:'secret',
    cwd:'/secret',command:'sensitive',adapter:'claude'};
  for(const args of [['--adapter','example'],['--source','generic','--name','my-bot']])
    assert.equal(run('hook.cjs',args,JSON.stringify(input)),'');
  const file=path.join(dir,'.agentbell/signals.jsonl');
  const before=fs.readFileSync(file,'utf8');
  assert.doesNotMatch(before,/secret|sensitive|claude|codex/);
  const view=menuModel.snapshot(menuModel.decode(before),Date.now(),new Inbox());
  assert.equal(view.counts.wait,2);
  assert.deepEqual(view.all.map(r=>r.sourceName).sort(),['Hook · example','Hook · my-bot']);
  const event=JSON.parse(before.split('\n')[0]);
  assert.equal(classify([{...event,kind:'PostToolUse'},event],Date.now()).state,'busy');
  assert.notEqual(view.all[0].id,view.all[1].id);
  run('hook.cjs',['--adapter','example'],JSON.stringify({...input,event:'unrecognized'}));
  assert.equal(fs.readFileSync(file,'utf8'),before);
  for(const args of [['--adapter','../bad'],['--adapter','constructor'],['--name','claude'],['--source','generic']])
    run('hook.cjs',args,'{}',false);
  assert.doesNotMatch(run('hook.cjs',['--adapter','example','--config']),/secret-id/);
  assert.equal(parse(JSON.stringify({...JSON.parse(before.split('\n')[0]),adapter:'unsafe<script>'})).groups.size,0);
});

test('Contributors can check each adapter without creating local data',t=>{
  const {dir,cli,run}=home(t);
  const items=cli(['adapters']);
  assert.ok(items.some(r=>r.id==='example' && r.events.includes('approval.shown')));
  const input={event:'started',session:{id:'secret'},prompt:'private'};
  const args=['--adapter','example','--check'];
  const result=run('hook.cjs',args,JSON.stringify(input));
  assert.equal(JSON.parse(result).kind,'UserPromptSubmit');
  assert.doesNotMatch(result,/secret|private/);
  run('hook.cjs',args,'{"event":"started"}',false);
  assert.equal(fs.existsSync(path.join(dir,'.agentbell')),false);
});
