'use strict';

// Native Windows hooks use a bundled console node.exe. Never ask a shell to
// launch Electron or inherit a project-local node shim from PATH.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createHash,randomUUID} = require('node:crypto');
const {adapters,project} = require('../adapters.cjs');
const engine = require('../engine.js');

const hosts = Object.freeze(['codex','claude']);
const day = 86400000, limit = 2 * 1024 * 1024;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const object = value => value && typeof value==='object' && !Array.isArray(value);
const check = ok => { if (!ok) throw Error('Unsafe or changed AgentBell configuration'); };
const stat = p => fs.lstatSync(p,{throwIfNoEntry:false});
const regular = st => st.isFile() && st.nlink===1;
const pending = new WeakMap();

function local(dir) {
  check(path.isAbsolute(dir) && !dir.includes('\0'));
  if (process.platform==='win32') {
    // Exclude network/device names, alternate streams and ambiguous aliases.
    check(/^[a-z]:[\\/]/i.test(dir) && !dir.slice(2).includes(':'));
    check(!dir.slice(3).split(/[\\/]/).some(s=>/[. ]$/.test(s)));
  }
  return path.normalize(dir);
}

function profile(env) {
  return local(env.USERPROFILE || (process.platform!=='win32' && env.HOME) || os.homedir());
}
function state(env) { return path.join(profile(env),'.agentbell','windows'); }

// lstat each ancestor. On Windows file links and directory junctions both
// surface as symlinks. New files inherit the local profile's directory ACLs.
function directory(dir,create=false) {
  const root = path.parse(dir).root;
  let current = root;
  for (const part of dir.slice(root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current,part);
    if (!stat(current)) {
      if (!create) return false;
      try { fs.mkdirSync(current,{mode:0o700}); }
      catch (err) { if (err.code!=='EEXIST') throw err; }
    }
    check(stat(current)?.isDirectory());
  }
  return true;
}

function read(file,tail=false) {
  if (!directory(path.dirname(file))) return null;
  const before = stat(file);
  if (!before) return null;
  check(regular(before));
  const fd = fs.openSync(file,fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const st = fs.fstatSync(fd);
    check(regular(st) && st.dev===before.dev && st.ino===before.ino);
    check(tail || st.size<=4*limit);
    const start = tail ? Math.max(0,st.size-limit) : 0;
    const bytes = Buffer.alloc(st.size-start);
    check(fs.readSync(fd,bytes,0,bytes.length,start)===bytes.length);
    if (start) {
      const end = bytes.indexOf(10);
      return {text:end<0?'':bytes.toString('utf8',end+1),partial:true};
    }
    const text = bytes.toString('utf8');
    check(Buffer.from(text).equals(bytes));
    return tail ? {text,partial:false} : text;
  } finally { fs.closeSync(fd); }
}

function feed(env,source,ts) {
  return path.join(state(env),source+'-'+new Date(ts).toISOString().slice(0,10)+'.jsonl');
}

// Store only the normalized adapter output. This channel has no routing data,
// prompt text, cwd or tool arguments. A single append keeps events together.
function record(source,input,env=process.env,now=Date.now()) {
  check(hosts.includes(source));
  const event = project(input,now,source);
  if (!event) return false;
  directory(state(env),true);
  const file = feed(env,source,now);
  const before = stat(file);
  if (before) check(regular(before));
  const flags = fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT | fs.constants.O_NOFOLLOW;
  const fd = fs.openSync(file,flags,0o600);
  try {
    const st = fs.fstatSync(fd);
    check(regular(st) && (!before || st.dev===before.dev && st.ino===before.ino));
    fs.writeSync(fd,JSON.stringify(event)+'\n');
  } finally { fs.closeSync(fd); }
  if (!before) {
    // Retain today and yesterday so a prompt can cross midnight.
    for (const name of fs.readdirSync(state(env))) {
      if (!/^(codex|claude)-\d{4}-\d{2}-\d{2}\.jsonl$/.test(name)) continue;
      if (name.slice(-16,-6)>=new Date(now-day).toISOString().slice(0,10)) continue;
      const old = path.join(state(env),name);
      try { if (regular(stat(old))) fs.unlinkSync(old); } catch {}
    }
  }
  return true;
}

function scan({env=process.env,now=Date.now()}={}) {
  const groups = new Map();
  let note = '';
  for (const source of hosts) for (const date of [now-day,now]) {
    try {
      const part = read(feed(env,source,date),true);
      if (!part) continue;
      const parsed = engine.parse(part.text);
      if (part.partial || parsed.partial || parsed.skipped) note ||= 'partial';
      for (const [id,events] of parsed.groups) {
        if (!id.startsWith(source+':')) continue;
        if (!groups.has(id)) groups.set(id,[]);
        for (const event of events) {
          if (now-event.ts>=day || event.ts>now+30000) continue;
          delete event.label;
          groups.get(id).push(event);
        }
      }
    } catch { note='error'; }
  }
  const sessions = [];
  for (const [id,events] of groups) {
    if (!events.length || events.some(e=>e.child)) continue;
    sessions.push({id,source:events[0].source,name:'会话 · '+id.split(':')[1].slice(0,8),events});
  }
  return {sessions,note};
}

function parse(raw) {
  if (raw===null) return {};
  const text = raw.replace(/^\uFEFF/,'');
  let keys = 0;
  const doc = JSON.parse(text,(_,value)=>{
    if (object(value)) keys+=Object.keys(value).length;
    if (typeof value==='number') check(Number.isFinite(value) && Math.abs(value)<=Number.MAX_SAFE_INTEGER);
    return value;
  });
  // JSON.parse silently drops repeated keys. Do not rewrite such files.
  const separators = text.match(/"(?:\\.|[^"\\])*"|:/g) || [];
  check(object(doc) && separators.filter(s=>s===':').length===keys);
  if (Object.hasOwn(doc,'hooks')) {
    check(object(doc.hooks));
    for (const groups of Object.values(doc.hooks)) {
      check(Array.isArray(groups) && groups.every(g=>object(g) && Array.isArray(g.hooks) && g.hooks.every(object)));
    }
  }
  return doc;
}

function commands(source,node,shell='powershell') {
  check(shell==='powershell' || shell==='cmd');
  const exe = local(node);
  const script = local(path.join(__dirname,'collector.cjs'));
  // Hosts may substitute placeholders and cmd expands %variables% and
  // !variables! even in quotes. PowerShell also recognizes smart quotes.
  for (const p of [exe,script]) {
    check(!/[%!$"\x00-\x1f\x60\x7f^&|<>\u2018-\u201f\u2028-\u202e\u2066-\u2069]/.test(p));
    check(directory(path.dirname(p)) && regular(stat(p)));
  }
  if (process.platform==='win32') check(/^node\.exe$/i.test(path.basename(exe)));
  // Codex uses the session shell, normally PowerShell on native Windows.
  // A quoted path alone is a string in PowerShell, so use the call operator.
  const literal = s => "'" + s.replaceAll("'","''") + "'";
  const command = source==='codex' && shell==='powershell'
    ? '& '+literal(exe)+' '+literal(script)+' codex'
    : '"'+exe+'" "'+script+'" '+source;
  const groups = {};
  for (const event of adapters[source].hooks) {
    // Claude exec form avoids Git Bash / PowerShell quoting differences.
    const handler=source==='claude' ? {command:exe,args:[script,source]} : {command};
    const group={hooks:[{type:'command',timeout:3,...handler}]};
    if (event==='Notification')
      group.matcher='^(permission_prompt|elicitation_dialog|elicitation_url_dialog)$';
    groups[event]=[group];
  }
  return {groups,command};
}

function prepare(source,options) {
  check(hosts.includes(source));
  const {env=process.env,action='setup'}=options;
  check(action==='setup' || action==='uninstall');
  const base = source==='codex'?env.CODEX_HOME:env.CLAUDE_CONFIG_DIR;
  const dir = local(base || path.join(profile(env),'.'+source));
  const p = path.join(dir,source==='codex'?'hooks.json':'settings.json');
  const journal = path.join(state(env),source+'-'+digest(p.toLowerCase()).slice(0,24)+'.json');
  const raw = read(p), manifest = read(journal);
  const data = parse(raw), hooks = data.hooks || {};
  const meta = manifest===null ? null : JSON.parse(manifest);
  if (manifest!==null) check(object(meta) && meta.version===1 && object(meta.owned) &&
    Array.isArray(meta.keys) && Object.keys(meta.owned).length && typeof meta.hadHooks==='boolean');
  const node = options.node || (process.versions.electron ?
    path.resolve(__dirname,'..','..','node.exe') : process.execPath);
  const {groups,command} = action==='setup' ? commands(source,node,options.shell) : {groups:{},command:''};
  const added=[], removed=[];
  const owned = meta?.owned || {};
  for (const [name,hash] of Object.entries(owned)) {
    const list = hooks[name];
    check(Array.isArray(list));
    const matching = list.filter(g=>digest(g)===hash);
    check(matching.length===1);
    if (digest(groups[name]?.[0] || null)===hash) continue;
    list.splice(list.indexOf(matching[0]),1);
    if (!list.length && !meta.keys.includes(name)) delete hooks[name];
    removed.push(name);
  }
  // Do not adopt existing handlers or install a duplicate beside a manual one.
  for (const [name,list] of Object.entries(hooks)) for (const group of list) {
    if (digest(group)===owned[name]) continue;
    for (const hook of group.hooks) {
      const args = Array.isArray(hook.args) ? hook.args : [];
      check(![hook.command,hook.commandWindows,...args].some(x=>typeof x==='string' && /[\\/]windows[\\/]collector\.cjs/i.test(x)));
    }
  }
  for (const [name,[group]] of Object.entries(groups)) {
    if (digest(group)===owned[name]) continue;
    (hooks[name]??=[]).push(group);
    added.push(name);
  }
  if (Object.keys(hooks).length || meta?.hadHooks) data.hooks=hooks;
  else delete data.hooks;
  let output = (raw?.startsWith('\uFEFF')?'\uFEFF':'')+JSON.stringify(data,null,2)+'\n';
  if (action==='uninstall' && meta && digest(data)===meta.originalDigest) {
    if (!meta.original) output=null;
    else {
      check(/^[a-f0-9-]{36}\.bak$/.test(meta.original));
      const original = read(path.join(state(env),'backups',meta.original));
      check(original!==null && digest(original)===meta.rawDigest);
      output=original;
    }
  }
  let last=0;
  if (meta) for (const ts of [Date.now()-day,Date.now()]) {
    const st=stat(feed(env,source,ts));
    if (st && regular(st) && st.mtimeMs>=meta.installed) last=Math.max(last,st.mtimeMs);
  }
  const token = digest([source,action,p,journal,raw,manifest,output]);
  const preview = {source,action,p,command,added,removed,active:!!meta,changed:!!(added.length || removed.length),
    installed:directory(dir),last,token};
  return {preview,raw,journal,manifest,meta,groups,output};
}

// The UI receives only the path, command and event names. Apply accepts only
// an actual in-process preview, then re-reads both files under an exclusive lock.
function plan(source,options={}) {
  const {preview} = prepare(source,options);
  pending.set(preview,{source,options:{...options},token:preview.token});
  return preview;
}

function replace(file,bytes,expected) {
  const tmp = path.join(path.dirname(file),'.agentbell-'+randomUUID());
  const fd = fs.openSync(tmp,'wx',0o600);
  try {
    try { fs.writeFileSync(fd,bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    check(read(file)===expected);
    fs.renameSync(tmp,file);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

function apply(preview) {
  const saved = pending.get(preview);
  check(saved && saved.token===preview.token);
  pending.delete(preview);
  const {source,options,token}=saved;
  const root=state(options.env || process.env);
  directory(root,true);
  const lock=path.join(root,'settings.lock');
  const fd=fs.openSync(lock,'wx',0o600);
  try {
    const {preview:next,raw,journal,manifest,meta,groups,output}=prepare(source,options);
    check(next.token===token);
    if (!next.changed) return false;
    const {p,action}=next;
    directory(path.dirname(p),true);
    const backup=raw===null?null:randomUUID()+'.bak';
    if (backup) {
      const dir=path.join(root,'backups');
      directory(dir,true);
      fs.writeFileSync(path.join(dir,backup),raw,{flag:'wx',mode:0o600});
    }
    check(read(p)===raw && read(journal)===manifest);
    if (action==='setup') {
      const old=parse(raw);
      const record={version:1,installed:Date.now(),owned:Object.fromEntries(
        Object.entries(groups).map(([name,[group]])=>[name,digest(group)])),
        keys:meta?.keys ?? Object.keys(old.hooks || {}),
        hadHooks:meta?.hadHooks ?? Object.hasOwn(old,'hooks'),
        original:meta?meta.original:backup,originalDigest:meta?.originalDigest ?? digest(old),
        rawDigest:meta?.rawDigest ?? digest(raw)};
      replace(journal,JSON.stringify(record),manifest);
      try { replace(p,output,raw); }
      catch (err) {
        if (manifest===null) fs.unlinkSync(journal);
        else replace(journal,manifest,JSON.stringify(record));
        throw err;
      }
    } else {
      if (output===null) fs.unlinkSync(p);
      else replace(p,output,raw);
      fs.unlinkSync(journal);
    }
    return true;
  } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}

module.exports={hosts,scan,plan,apply,record,local,directory};
