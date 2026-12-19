'use strict';
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {transcript}=require('./private.cjs');

// Only inspect filenames. Never fall back to the newest or most recently modified thread.
function locate(env=process.env) {
  const id=env.CODEX_THREAD_ID;
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) throw Error('Missing thread ID');
  const root=path.join(env.CODEX_HOME||path.join(os.homedir(),'.codex'),'sessions');
  const hits=[];
  function visit(dir,depth) {
    const entries=fs.readdirSync(dir,{withFileTypes:true});
    for(const e of entries) {
      const p=path.join(dir,e.name);
      if(depth<3) {
        if(e.isDirectory() && (depth===0?/^\d{4}$/:/^\d{2}$/).test(e.name)) visit(p,depth+1);
      } else if(e.isFile() && e.name.endsWith('-'+id+'.jsonl') && transcript({id,name:e.name},env)===p) {
        const st=fs.lstatSync(p);
        if(st.isFile() && st.uid===process.getuid() && st.nlink===1) hits.push(p);
      }
    }
  }
  visit(root,0);
  if(hits.length!==1) throw Error('No unique rollout');
  return hits[0];
}

if(require.main===module) {
  try { process.stdout.write(locate()); }
  catch {
    console.error('找不到唯一匹配的 Codex 会话。请从当前 Codex 会话启动，或在铃铛菜单中手选日志。');
    process.exitCode=1;
  }
}
module.exports={locate};
