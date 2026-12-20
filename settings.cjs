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
  if(source==='gemini') return path.join(home,'.gemini','settings.json');
  if(source==='antigravity') return path.join(home,'.gemini','config','hooks.json');
  if(source==='trae' || source==='trae-cn') return path.join(home,'.'+source,'hooks.json');
  if(source==='pi') return path.join(process.env.PI_CODING_AGENT_DIR||path.join(home,'.pi','agent'),'extensions','agentbell.js');
  if(source==='gemini-app') return path.join(root,'gemini-desktop.json');
  throw Error('Unknown source');
}
function snapshot(p) {
  const st=fs.lstatSync(p,{throwIfNoEntry:false});
  if(!st) return null;
  if(!st.isFile() || st.nlink!==1 || st.uid!==process.getuid() || st.size>4194304)
    throw Error('Unsupported configuration file');
  return fs.readFileSync(p,'utf8');
}
const object=x=>x && typeof x==='object' && !Array.isArray(x);
function parse(text,source) {
  const data=text===null ? {} : JSON.parse(text);
  if(!object(data)) throw Error('Invalid settings');
  if(source.startsWith('trae') && Object.hasOwn(data,'version') && data.version!==1)
    throw Error('Unsupported TRAE hooks version');
  if(source==='antigravity') {
    // Native format is a map of named definitions, with no outer "hooks" key.
    for(const definition of Object.values(data)) {
      if(!object(definition)) throw Error('Invalid hook definition');
      for(const [event,entries] of Object.entries(definition)) {
        if(event==='enabled' && typeof entries==='boolean') continue;
        if(!Array.isArray(entries) || !entries.every(h=>object(h) &&
          (typeof h.command==='string' || (Array.isArray(h.hooks) &&
            h.hooks.every(c=>object(c) && typeof c.command==='string')))))
          throw Error('Invalid hook handler');
      }
    }
    return data;
  }
  if(Object.hasOwn(data,'hooks') && !object(data.hooks)) throw Error('Invalid hooks');
  for (const [name,groups] of Object.entries(data.hooks||{})) {
    if(source==='gemini' && (name==='enabled' && typeof groups==='boolean' ||
      name==='disabled' && Array.isArray(groups) && groups.every(g=>typeof g==='string'))) continue;
    if (!Array.isArray(groups) || !groups.every(g=>object(g) && Array.isArray(g.hooks) && g.hooks.every(object)))
      throw Error('Invalid hook group');
  }
  return data;
}
function handlers(events) {
  return Object.values(events).filter(Array.isArray).flat().filter(object).flatMap(g=>g.hooks||[g]);
}
function manifest(source,p) {
  return path.join(root,'installed-'+source+'-'+digest(p).slice(0,16)+'.json');
}
// Pi owns a standalone extension. Gemini Desktop only has a local opt-in
// flag. Never adopt a pre-existing file or remove an edited one.
const standalone=source=>source==='pi'||source==='gemini-app';
function inspectFile(source,p,raw,journal,meta) {
  const active=!!meta && raw!==null && meta.content===digest(raw) &&
    (source!=='gemini-app' || raw===JSON.stringify({version:1,observeGeneration:true})+'\n');
  const manual=!active && (raw!==null || !!meta);
  const pi=source==='pi';
  const installed=pi?(process.env.PATH||'').split(':').some(dir=>dir && fs.existsSync(path.join(dir,'pi'))):
    fs.existsSync('/Applications/Gemini.app');
  const status=pi && active && readPrivate(path.join(root,'pi.json'));
  const last=status?.ok && status.ts>=meta.installed?status.ts:0;
  const state=manual?'同名文件或本地修改 · 请手动核对':!active?
    (pi && !installed && fs.existsSync(path.dirname(path.dirname(p)))?'发现配置 · 未找到 pi 命令':'尚未接入'):
    !pi?'已启用 · 在菜单栏检查辅助功能权限':last?'已收到宿主事件':
    status && !status.ok?'采集异常':'已配置 · 请在 Pi 中 /reload';
  return {source,p,raw,journal,meta,active,manual,installed,state,last,orca:false};
}
function planFile(info,action,options) {
  const {p,source,raw,meta}=info;
  if(info.manual) throw Error('Modified or unowned file');
  const setup=action==='setup';
  const output=setup?(source==='pi'?require('./pi.cjs').extension(options):
    JSON.stringify({version:1,observeGeneration:true})+'\n'):null;
  const changed=raw!==output;
  const feature=source==='pi'?'Pi extension':'Gemini Desktop · 本机观察';
  const command=source==='pi'?require.resolve('./pi.cjs'):undefined;
  return {...info,action,changed,output,command,added:changed && setup?[feature]:[],
    removed:changed && !setup?[feature]:[],token:digest([action,source,p,raw,meta,output])};
}
function inspect(source) {
  const p=location(source), raw=snapshot(p);
  const journal=manifest(source,p), meta=readPrivate(journal);
  if(standalone(source)) return inspectFile(source,p,raw,journal,meta);
  const data=parse(raw,source);
  const ag=source==='antigravity';
  const existing=ag?data.agentbell||{}:data.hooks||{};
  const owned=meta?.hooks||{};
  const present=Object.keys(owned).filter(key=>existing[key]?.some(g=>same(g,owned[key][0])));
  const active=!!meta && (ag?same(existing,owned):present.length>0 && present.length===Object.keys(owned).length);
  const all=ag?Object.values(data).flatMap(handlers):handlers(existing);
  const other=all.map(h=>h.command).filter(s=>typeof s==='string');
  const managed=handlers(owned).map(h=>h.command);
  const nameCollision=ag && !meta && Object.hasOwn(data,'agentbell');
  const manual=nameCollision ||
    other.some(cmd=>cmd.includes(require.resolve('./hook.cjs')) && !managed.includes(cmd));
  const status=readPrivate(path.join(root,source+'.json'));
  let state='尚未接入';
  if(manual) state='发现手动配置，请检查重复项';
  if(nameCollision) state='已有同名 agentbell 配置 · 请手动核对';
  if(meta && !active) state='配置已变更，请核对';
  if(active) {
    state=source==='codex'?'已配置 · 请在 /hooks 检查信任，等待事件':'已配置 · 等待新会话事件';
    if(status && status.ts>=meta.installed) state=status.ok?'已收到宿主事件':'采集异常 · 检查本地目录权限';
  }
  const apps={codex:['ChatGPT','Codex'],claude:['Claude'],gemini:[],antigravity:['Antigravity','Antigravity IDE'],
    trae:['Trae','TRAE'],'trae-cn':['Trae CN','TRAE CN']};
  const binary=source==='antigravity'?'agy':source;
  const installed=apps[source].some(a=>fs.existsSync('/Applications/'+a+'.app')) ||
    (process.env.PATH||'').split(':').some(d=>d && fs.existsSync(path.join(d,binary))) ||
    (['codex','claude'].includes(source) && (raw!==null || fs.existsSync(path.dirname(p))));
  if(!installed && raw!==null && !meta && !manual) state='发现配置 · 未找到宿主命令';
  if(source==='gemini') {
    const disabled=[data.hooksConfig?.disabled,data.hooks?.disabled].filter(Array.isArray).flat();
    if(data.hooksConfig?.enabled===false || data.hooks?.enabled===false ||
      handlers(owned).some(h=>disabled.includes(h.name)||disabled.includes(h.command)))
      state='宿主已禁用部分或全部 Hook · 请在 /hooks 核对';
  }
  if(ag && existing.enabled===false) state='宿主已禁用该 Hook · 保持原设置';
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
  if(standalone(source)) return planFile(info,action,options);
  if(action==='setup' && manual) throw Error('Existing manual configuration');
  const ag=source==='antigravity';
  const desired=action==='setup'?config(source,options)[ag?'agentbell':'hooks']:{};
  const added=[],removed=[];
  if(ag) {
    // Own the entire named definition or leave it untouched, including user edits.
    if(meta && !info.active && action==='setup') throw Error('Managed definition changed');
    if((!meta || info.active) && !same(owned,desired)) {
      removed.push(...Object.keys(owned));
      added.push(...Object.keys(desired));
      if(action==='setup') data.agentbell=desired;
      else delete data.agentbell;
    }
  } else {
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
    if(source.startsWith('trae')) {
      if(action==='setup') data.version=1;
      else if(meta?.addedVersion && digest(Object.fromEntries(Object.entries(data).filter(([k])=>k!=='version')))===meta.originalDigest)
        delete data.version;
    }
  }
  const forget=action==='uninstall' && !!meta && !removed.length;
  const changed=!!(added.length||removed.length||forget);
  let output=changed ? JSON.stringify(data,null,2)+'\n' : raw;
  if(action==='uninstall' && meta && changed && meta.original && digest(data)===meta.originalDigest) {
    const backup=path.join(root,'backups',path.basename(meta.original));
    const original=snapshot(backup);
    if(original!==null && same(parse(original,source),data)) output=original;
  }
  const token=digest([action,source,p,raw,meta,desired]);
  const command=handlers(desired)[0]?.command;
  return {...info,action,desired,command,added,removed,changed,output,token,forget};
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
    const single=standalone(source);
    const old=single?{}:parse(raw,source);
    const next=single?{installed:Date.now(),content:digest(output)}:
      {installed:Date.now(),hooks:desired,addedVersion:meta?.addedVersion??(source.startsWith('trae') && !Object.hasOwn(old,'version')),
      hadHooks:meta?.hadHooks??Object.hasOwn(old,'hooks'),
      initialKeys:meta?.initialKeys??Object.keys(old.hooks||{}),
      original:meta?meta.original:(raw===null?null:backup),originalDigest:meta?.originalDigest??digest(old)};
    const guard=()=>{if(snapshot(p)!==raw) throw Error('Concurrent change');};
    guard();
    if(action==='setup') atomic(journal,JSON.stringify(next));
    try {
      if(action==='uninstall' && (single || (!meta.original && !Object.keys(change.data).length))) {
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
