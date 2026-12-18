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
for (const source of Object.keys(adapters)) {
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
