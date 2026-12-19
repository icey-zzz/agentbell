'use strict';
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {transcript}=require('./private.cjs');
const {hash}=require('./adapters.cjs');
const {day}=require('./engine.js');

// Only inspect filenames. Never fall back to the newest or most recently modified thread.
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

// Only the explicit recent view uses discovery. Reuse the hook identity so a
// thread with both a rollout and hook signals gets one card and one count.
function recent(env=process.env,now=Date.now()) {
  const unique=new Map();
  walk(env,name=>name.startsWith('rollout-') && name.endsWith('.jsonl'),(file,id,st)=>{
    if(now-st.mtimeMs>=day) return;
    const key='codex:'+hash(id);
    unique.set(key,unique.has(key)?null:{file,key});
  });
  return [...unique.values()].filter(Boolean);
}

if(require.main===module) {
  try { process.stdout.write(locate()); }
  catch {
    console.error('找不到唯一匹配的 Codex 会话。请从当前 Codex 会话启动，或在小猫菜单中手选日志。');
    process.exitCode=1;
  }
}
module.exports={locate,recent};
