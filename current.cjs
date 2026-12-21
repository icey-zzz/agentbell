'use strict';
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {transcript}=require('./private.cjs');
const {hash}=require('./adapters.cjs');
const {day,codexChild}=require('./engine.js');

// Discovery only inspects filenames. Never fall back to the newest thread.
function walk(env,select,accept) {
  const root=path.join(env.CODEX_HOME||path.join(os.homedir(),'.codex'),'sessions');
  if(!fs.lstatSync(root,{throwIfNoEntry:false})?.isDirectory()) return;
  function visit(dir,depth) {
    const entries=fs.readdirSync(dir,{withFileTypes:true});
    for(const e of entries) {
      const p=path.join(dir,e.name);
      if(depth<3) {
        if(e.isDirectory() && (depth===0?/^\d{4}$/:/^\d{2}$/).test(e.name)) visit(p,depth+1);
      } else if(e.isFile() && select(e.name)) {
        const id=/([a-f0-9-]{36})\.jsonl$/i.exec(e.name)?.[1];
        if(transcript({id,name:e.name},env)!==p) continue;
        const st=fs.lstatSync(p,{throwIfNoEntry:false});
        if(st?.isFile() && st.uid===process.getuid() && st.nlink===1) accept(p,id,st);
      }
    }
  }
  visit(root,0);
}

function locate(env=process.env) {
  const id=env.CODEX_THREAD_ID;
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) throw Error('Missing thread ID');
  const hits=[];
  walk(env,name=>name.endsWith('-'+id+'.jsonl'),p=>hits.push(p));
  if(hits.length!==1) throw Error('No unique rollout');
  return hits[0];
}

// Reuse the hook identity for discovery and click-time validation so a
// thread with both a rollout and hook signals gets one card and one count.
function candidates(env,now) {
  const unique=new Map();
  walk(env,name=>name.startsWith('rollout-') && name.endsWith('.jsonl'),(file,id,st)=>{
    if(now-st.mtimeMs>=day) return;
    const key='codex:'+hash(id);
    unique.set(key,unique.has(key)?null:{file,key});
  });
  return [...unique.values()].filter(Boolean);
}

// Only inspect the bounded first record of an owned, uniquely matched file.
// Keep routing and visibility separate: a CLI session may be visible without a link.
function metadata({file,key},env,now) {
  let fd;
  try {
    fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
    const st=fs.fstatSync(fd);
    if(!st.isFile() || st.uid!==process.getuid() || st.nlink!==1 ||
       st.mtimeMs>now+30000 || now-st.mtimeMs>=day) return null;
    const buf=Buffer.alloc(Math.min(st.size,128*1024));
    const bytes=fs.readSync(fd,buf,0,buf.length,0);
    const end=buf.subarray(0,bytes).indexOf(10);
    if(end<0) return null;
    const {type,payload:p}=JSON.parse(buf.toString('utf8',0,end));
    const id=p?.id;
    if(type!=='session_meta' || 'codex:'+hash(id)!==key ||
       transcript({id,name:path.basename(file)},env)!==file) return null;
    if(codexChild(p)) return {child:true};
    if(typeof p.source!=='string') return null;
    const desktop=p.originator==='Codex Desktop' && p.source==='vscode';
    return {key,id,desktop,fileId:st.dev+'-'+st.ino};
  } catch {return null;} // A file may be rotating or only partially written.
  finally {if(fd!==undefined) fs.closeSync(fd);}
}

function recent(env=process.env,now=Date.now(),hidden=new Set()) {
  return candidates(env,now).filter(row=>{
    if(!metadata(row,env,now)?.child) return true;
    hidden.add(row.key);
    return false;
  });
}

function logTargets(keys,env=process.env,now=Date.now()) {
  const requested=new Set(keys.filter(k=>/^log:[a-f0-9]{12}$/.test(k)));
  const found=new Map();
  if(!requested.size) return found;
  for(const row of candidates(env,now)) {
    const name='log:'+hash(row.file);
    if(!requested.has(name)) continue;
    if(found.has(name)) {found.set(name,null);continue;}
    const info=metadata(row,env,now);
    found.set(name,info?.child?null:info);
  }
  return found;
}

if(require.main===module) {
  try { process.stdout.write(locate()); }
  catch {
    console.error('找不到唯一匹配的 Codex 会话。请从当前 Codex 会话启动，或在小猫菜单中手选日志。');
    process.exitCode=1;
  }
}
module.exports={locate,recent,logTargets};
