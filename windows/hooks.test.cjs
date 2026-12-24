'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {hosts,scan,plan,apply,record} = require('./hooks.cjs');
const engine = require('../engine.js');

function profile(t) {
  const temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'AgentBell 测试 '));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const env = {USERPROFILE:temp,HOME:temp,CODEX_HOME:path.join(temp,'my Codex'),
    CLAUDE_CONFIG_DIR:path.join(temp,'my Claude')};
  const root = path.join(temp,'.agentbell','windows');
  return {env,root,temp};
}
const read = file=>fs.readFileSync(file,'utf8');
function write(file,text) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,text);
}
const group = {matcher:'*',hooks:[{type:'command',command:'orca observer'}]};

for (const host of hosts) {
  test(host+': preserving unrelated settings, byte-exact backup, idempotent install and removal',t=>{
    const {env,root} = profile(t);
    const {p} = plan(host,{env});
    assert.equal(path.dirname(p),env[host==='codex'?'CODEX_HOME':'CLAUDE_CONFIG_DIR']);
    assert.equal(fs.existsSync(root),false);
    assert.equal(fs.existsSync(p),false);
    const original={feature:true,value:'not-for-preview',hooks:{SessionStart:[],Stop:[group],PreToolUse:[]}};
    const raw = '\uFEFF'+JSON.stringify(original)+'\r\n';
    write(p,raw);
    const preview=plan(host,{env});
    assert.equal(preview.active,false);
    assert.ok(preview.added.includes('PermissionRequest'));
    assert.equal(JSON.stringify(preview).includes(original.value),false);
    assert.equal(fs.existsSync(root),false);
    assert.equal(apply(preview),true);
    const data=JSON.parse(read(p).slice(1));
    assert.deepEqual(data.hooks.Stop[0],group);
    assert.equal(data.value,original.value);
    assert.equal(data.hooks.Stop.length,2);
    const backups=path.join(root,'backups');
    assert.equal(read(path.join(backups,fs.readdirSync(backups)[0])),raw);
    const again=plan(host,{env});
    assert.equal(again.active,true);
    assert.equal(again.changed,false);
    assert.equal(apply(again),false);
    const uninstall=plan(host,{env,action:'uninstall'});
    assert.deepEqual(uninstall.removed.sort(),preview.added.sort());
    assert.equal(apply(uninstall),true);
    assert.equal(read(p),raw);
    assert.equal(apply(plan(host,{env,action:'uninstall'})),false);
  });

  test(host+': a new file is removed only when no other changes were made',t=>{
    const {env}=profile(t);
    const preview=plan(host,{env});
    apply(preview);
    apply(plan(host,{env,action:'uninstall'}));
    assert.equal(fs.existsSync(preview.p),false);
    apply(plan(host,{env}));
    const data=JSON.parse(read(preview.p));
    data.hooks.Stop.push(group);
    data.other=true;
    write(preview.p,JSON.stringify(data));
    apply(plan(host,{env,action:'uninstall'}));
    assert.deepEqual(JSON.parse(read(preview.p)),{hooks:{Stop:[group]},other:true});
  });

  test(host+': run the configured passive collector through stdin in an isolated profile',t=>{
    const {env,root,temp}=profile(t);
    // Only the bundled modules are present. Exercise quoted paths with spaces
    // and Unicode, independent of the source checkout and its extra files.
    const app=path.join(temp,"My cat's portable app",'resources','app');
    fs.mkdirSync(path.join(app,'windows'),{recursive:true});
    for (const f of ['adapters.cjs','engine.js','windows/hooks.cjs','windows/collector.cjs'])
      fs.copyFileSync(path.join(__dirname,'..',f),path.join(app,f));
    const packed=require(path.join(app,'windows','hooks.cjs'));
    const preview=packed.plan(host,{env});
    packed.apply(preview);
    const handler=JSON.parse(read(preview.p)).hooks.Stop[0].hooks[0];
    const script=path.join(app,'windows','collector.cjs');
    if (host==='claude') {
      assert.equal(handler.command,process.execPath);
      assert.deepEqual(handler.args,[script,host]);
    } else {
      const escaped=s=>s.replaceAll("'","''");
      assert.equal(handler.command,"& '"+escaped(process.execPath)+"' '"+escaped(script)+"' codex");
    }
    const run=(exe,args,windowsVerbatimArguments=false)=>{
      const result=spawnSync(exe,args,{
        windowsVerbatimArguments,env:{...process.env,...env},encoding:'utf8',timeout:8000,
        input:JSON.stringify({hook_event_name:'Stop',session_id:'private-id',prompt:'NEVER PERSIST',cwd:'private-path'})});
      assert.equal(result.status,0);
      assert.equal(result.stdout,'');
      assert.equal(result.stderr,'');
    };
    if (process.platform==='win32' && host==='codex') {
      const powershell = path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
      run(powershell,['-NoProfile','-NonInteractive','-Command',handler.command]);
      assert.equal(scan({env}).sessions[0]?.events.length,1);
      const pwsh=path.join(process.env.ProgramFiles,'PowerShell','7','pwsh.exe');
      if (fs.existsSync(pwsh)) {
        run(pwsh,['-NoProfile','-NonInteractive','-Command',handler.command]);
        assert.equal(scan({env}).sessions[0]?.events.length,2);
      }
      const cmd=packed.plan(host,{env,shell:'cmd'});
      assert.equal(cmd.command,'"'+process.execPath+'" "'+script+'" codex');
      run(process.env.ComSpec,['/d','/s','/c','"'+cmd.command+'"'],true);
      assert.equal(scan({env}).sessions[0]?.events.length,fs.existsSync(pwsh)?3:2);
    } else run(process.execPath,[script,host]);
    const data=scan({env});
    assert.equal(data.note,'');
    assert.equal(data.sessions.length,1);
    assert.equal(data.sessions[0].events[0].kind,'Stop');
    const file=fs.readdirSync(root).find(name=>name.endsWith('.jsonl'));
    assert.doesNotMatch(read(path.join(root,file)),/private|NEVER PERSIST/);
    assert.ok(packed.plan(host,{env}).last>0);
  });
}

test('setup and removal reject a stale preview, a copied token or a modified handler',t=>{
  const {env}=profile(t);
  const preview=plan('claude',{env});
  assert.throws(()=>apply({...preview}));
  write(preview.p,'{"new":1}');
  assert.throws(()=>apply(preview));
  assert.equal(read(preview.p),'{"new":1}');
  apply(plan('claude',{env}));
  const removal=plan('claude',{env,action:'uninstall'});
  const data=JSON.parse(read(preview.p));
  data.hooks.Stop[0].hooks[0].timeout=9;
  const changed=JSON.stringify(data);
  write(preview.p,changed);
  assert.throws(()=>apply(removal));
  assert.throws(()=>plan('claude',{env,action:'uninstall'}));
  assert.throws(()=>plan('claude',{env}));
  assert.equal(read(preview.p),changed);
});

test('reject malformed, lossy, duplicate and unowned settings without writing',t=>{
  const {env,root}=profile(t);
  const {p}=plan('codex',{env});
  for (const text of ['{','{"hooks":null}','{"hooks":{"Stop":{}}}','{"hooks":{},"hooks":{}}',
    '{"another":99999999999999999999}','{"hooks":{"Stop":[{"hooks":[{"command":"x/windows/collector.cjs"}]}]}}',
    '{"hooks":{"Stop":[{"hooks":[{"commandWindows":"x/windows/collector.cjs"}]}]}}']) {
    write(p,text);
    assert.throws(()=>plan('codex',{env}));
    assert.equal(read(p),text);
  }
  assert.equal(fs.existsSync(root),false);
  assert.throws(()=>plan('other',{env}));
  assert.throws(()=>plan('codex',{env:{...env,CODEX_HOME:'relative'}}));
});

test('Codex PowerShell defaults to literal invocation and protects shell selection',t=>{
  const {env,temp}=profile(t);
  const node=path.join(temp,"Someone's node",'node.exe');
  write(node,'fixture');
  const preview=plan('codex',{env,node});
  assert.ok(preview.command.startsWith("& '"+node.replaceAll("'","''")+"' "));
  const cmd=plan('codex',{env,node,shell:'cmd'});
  assert.ok(cmd.command.startsWith('"'+node+'" '));
  assert.notEqual(preview.token,cmd.token);
  assert.throws(()=>plan('codex',{env,node,shell:'unsupported'}));
  for (const name of ['smart\u2019quote','smart\u201cquote','%USERPROFILE%','$(expr)','var!','test&other']) {
    const unsafe=path.join(temp,name,'node.exe');
    write(unsafe,'fixture');
    assert.throws(()=>plan('codex',{env,node:unsafe}));
  }
  fs.linkSync(node,path.join(temp,'other.exe'));
  assert.throws(()=>plan('codex',{env,node}));
});

test('directories, shared hard links, junctions and expandable command paths fail closed',t=>{
  const {env,temp}=profile(t);
  const {p}=plan('codex',{env});
  const other=path.join(temp,'source');
  write(other,'{}');
  fs.mkdirSync(path.dirname(p));
  fs.linkSync(other,p);
  assert.throws(()=>plan('codex',{env}));
  fs.unlinkSync(p);
  fs.rmdirSync(path.dirname(p));
  const protectedDir=path.join(temp,'untouched');
  fs.mkdirSync(protectedDir);
  fs.symlinkSync(protectedDir,path.dirname(p),'junction');
  assert.throws(()=>plan('codex',{env}));
  assert.deepEqual(fs.readdirSync(protectedDir),[]);
  const bad=path.join(temp,'%PATH%','node.exe');
  write(bad,'fixture');
  assert.throws(()=>plan('claude',{env,node:bad}));
  if (process.platform==='win32') {
    for (const unsafe of ['\\\\server\\share','C:\\one:two','C:\\folder.','\\rooted']) {
      assert.throws(()=>plan('codex',{env:{...env,CODEX_HOME:unsafe}}));
    }
  }
});

test('anonymous hook signals retain host-specific semantics across UTC midnight',t=>{
  const {env}=profile(t);
  const now=Date.UTC(2026,0,2,0,0,3);
  const msg={session_id:'same',hook_event_name:'PermissionRequest',request_id:'r',tool_use_id:'tool'};
  for (const host of hosts) record(host,msg,env,now-4000);
  record('claude',{...msg,hook_event_name:'Notification',notification_type:'permission_prompt'},env,now-1000);
  record('codex',{...msg,session_id:'guardian',thread_source:'guardian_review'},env,now);
  assert.equal(record('claude',{...msg,hook_event_name:'Notification',notification_type:'idle_prompt'},env,now),false);
  const rows=scan({env,now}).sessions;
  assert.equal(rows.length,2);
  const states=Object.fromEntries(rows.map(r=>[r.source,engine.classify(r.events,now).state]));
  assert.deepEqual(states,{codex:'verify',claude:'wait'});
  record('claude',{...msg,hook_event_name:'PostToolUse'},env,now);
  const claude=scan({env,now}).sessions.find(s=>s.source==='claude');
  assert.notEqual(engine.classify(claude.events,now).state,'wait');
  assert.deepEqual(scan({env,now:now+engine.day}),{sessions:[],note:''});
});
