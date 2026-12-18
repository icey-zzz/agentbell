'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
const {project,adapters}=require('./adapters.cjs');
const {parse,classify,Inbox}=require('./engine.js');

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
  assert.equal(state([...pending,event('Interrupt')]).state,'done');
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
test('Cross-agent demo includes the six states in product order',()=>{
  const menu=require('./menu-model.js');
  const rows=menu.snapshot(menu.example(0),menu.demoTime,new Inbox()).all;
  assert.deepEqual(rows.map(r=>r.state),['wait','verify','failed','busy','done','unknown']);
  assert.deepEqual(new Set(rows.map(r=>r.source)),new Set(Object.keys(adapters)));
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
  assert.equal(state(events).state,'done');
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
