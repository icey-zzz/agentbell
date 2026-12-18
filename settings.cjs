'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {isDeepStrictEqual:same}=require('node:util');
const {adapters,config}=require('./adapters.cjs');
const {root,directory,atomic,readPrivate}=require('./private.cjs');
const digest=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
function location(source) {
  const home=os.homedir();
  if(source==='codex') return path.join(process.env.CODEX_HOME||path.join(home,'.codex'),'hooks.json');
  if(source==='claude') return path.join(process.env.CLAUDE_CONFIG_DIR||path.join(home,'.claude'),'settings.json');
  throw Error('Unknown source');
}
function snapshot(p) {
  const st=fs.lstatSync(p,{throwIfNoEntry:false});
  if(!st) return null;
  if(!st.isFile() || st.nlink!==1 || st.uid!==process.getuid() || st.size>4194304)
    throw Error('Unsupported configuration file');
  return fs.readFileSync(p,'utf8');
}
function parse(text) {
  const data=text===null ? {} : JSON.parse(text);
  const object=x=>x && typeof x==='object' && !Array.isArray(x);
  if(!object(data) || (Object.hasOwn(data,'hooks') && !object(data.hooks))) throw Error('Invalid settings');
  for (const groups of Object.values(data.hooks||{})) {
    if (!Array.isArray(groups) || !groups.every(g=>object(g) && Array.isArray(g.hooks) && g.hooks.every(object)))
      throw Error('Invalid hook group');
  }
  return data;
}
function manifest(source,p) {
  return path.join(root,'installed-'+source+'-'+digest(p).slice(0,16)+'.json');
}
function inspect(source) {
  const p=location(source), raw=snapshot(p), data=parse(raw);
  const journal=manifest(source,p), meta=readPrivate(journal);
  const existing=data.hooks||{};
  const owned=meta?.hooks||{};
  const present=Object.keys(owned).filter(key=>existing[key]?.some(g=>same(g,owned[key][0])));
  const active=present.length>0 && present.length===Object.keys(owned).length;
  const other=Object.values(existing).flat().flatMap(g=>g.hooks).map(h=>h.command).filter(s=>typeof s==='string');
  const manual=other.some(cmd=>cmd.includes(require.resolve('./hook.cjs')) &&
    !Object.values(owned).some(gs=>gs[0].hooks[0].command===cmd));
  const status=readPrivate(path.join(root,source+'.json'));
  let state='尚未接入';
  if(manual) state='发现手动配置，请检查重复项';
  if(meta && !active) state='配置已变更，请核对';
  if(active) {
    state=source==='codex'?'已配置 · 请在 /hooks 检查信任，等待事件':'已配置 · 等待新会话事件';
    if(status && status.ts>=meta.installed) state=status.ok?'已收到宿主事件':'采集异常 · 检查本地目录权限';
  }
  const app=source==='codex'?['ChatGPT','Codex']:['Claude'];
  const installed=raw!==null || fs.existsSync(path.dirname(p)) ||
    app.some(a=>fs.existsSync('/Applications/'+a+'.app')) ||
    (process.env.PATH||'').split(':').some(d=>d && fs.existsSync(path.join(d,source)));
  return {source,p,raw,data,journal,meta,owned,present,active,manual,installed,state,
    orca:other.some(c=>/orca/i.test(c)),last:active && status?.ok && status.ts>=meta.installed?status.ts:0};
}
function doctor(source) {
  try {
    const {installed,state,active,meta,orca,last}=inspect(source);
    return {source,installed,state,active,managed:!!meta,orca,last};
  } catch {return {source,state:'配置或采集记录异常 · 已停止写入',error:true};}
}
function plan(source,action,options={}) {
  const info=inspect(source);
  const {p,raw,data,owned,meta,manual}=info;
  if(action!=='setup' && action!=='uninstall') throw Error('Unsupported operation');
  if(action==='setup' && manual) throw Error('Existing manual configuration');
  const desired=action==='setup'?config(source,options).hooks:{};
  const added=[],removed=[];
  const hooks=data.hooks||{};
  for (const [key,groups] of Object.entries(owned)) {
    const matches=(hooks[key]||[]).filter(g=>same(g,groups[0]));
    if(matches.length!==1) {
      if(action==='setup') throw Error('Managed configuration changed');
      continue; // Never delete a modified or ambiguous third-party group.
    }
    if(same(groups,desired[key])) continue;
    hooks[key].splice(hooks[key].findIndex(g=>same(g,groups[0])),1);
    if(!hooks[key].length && !meta.initialKeys.includes(key)) delete hooks[key];
    removed.push(key);
  }
  for(const [key,groups] of Object.entries(desired)) {
    if(same(groups,owned[key])) continue;
    (hooks[key]??=[]).push(groups[0]);
    added.push(key);
  }
  if(Object.keys(hooks).length || (meta?.hadHooks??Object.hasOwn(data,'hooks'))) data.hooks=hooks;
  else delete data.hooks;
  const forget=action==='uninstall' && !!meta && !removed.length;
  const changed=!!(added.length||removed.length||forget);
  let output=changed ? JSON.stringify(data,null,2)+'\n' : raw;
  if(action==='uninstall' && meta && changed && meta.original && digest(data)===meta.originalDigest) {
    const backup=path.join(root,'backups',path.basename(meta.original));
    const original=snapshot(backup);
    if(original!==null && same(parse(original),data)) output=original;
  }
  const token=digest([action,source,p,raw,meta,desired]);
  return {...info,action,desired,added,removed,changed,output,token,forget};
}
function apply(source,action,options,token) {
  const lock=path.join(directory(),'settings.lock');
  const fd=fs.openSync(lock,'wx',0o600);
  try {
    const change=plan(source,action,options);
    if(token!==change.token) throw Error('Stale preview');
    if(!change.changed) return false;
    const {p,raw,meta,desired,journal,output}=change;
    if(change.forget) {
      if(snapshot(p)!==raw) throw Error('Concurrent change');
      fs.unlinkSync(journal);
      return true;
    }
    const dir=path.dirname(p);
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    if(!fs.lstatSync(dir).isDirectory()) throw Error('Unsafe directory');
    const backup=source+'-'+crypto.randomUUID()+'.bak';
    if(raw!==null) fs.writeFileSync(path.join(directory('backups'),backup),raw,{mode:0o600,flag:'wx'});
    const old=parse(raw);
    const next={installed:Date.now(),hooks:desired,hadHooks:meta?.hadHooks??Object.hasOwn(old,'hooks'),
      initialKeys:meta?.initialKeys??Object.keys(old.hooks||{}),
      original:meta?meta.original:(raw===null?null:backup),originalDigest:meta?.originalDigest??digest(old)};
    const guard=()=>{if(snapshot(p)!==raw) throw Error('Concurrent change');};
    guard();
    if(action==='setup') atomic(journal,JSON.stringify(next));
    try {
      if(action==='uninstall' && !meta.original && !Object.keys(change.data).length) {
        guard(); fs.unlinkSync(p);
      } else atomic(p,output,guard);
    } catch(error) {
      if(action==='setup') {
        if(meta) atomic(journal,JSON.stringify(meta));
        else fs.unlinkSync(journal);
      }
      throw error;
    }
    if(action==='uninstall') fs.unlinkSync(journal);
    return true;
  } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}
module.exports={plan,apply,doctor,location};
