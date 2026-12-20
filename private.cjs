'use strict';
const os=require('node:os');
const path=require('node:path');
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const {providers}=require('./engine.js');
const {hash,displayName}=require('./adapters.cjs');
const {reference}=require('./titles.cjs');
const root=path.join(os.homedir(),'.agentbell');
const day=86400000;
const keyPattern=new RegExp('^('+Object.keys(providers).join('|')+'):[a-f0-9]{12}$');
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const handle=/^term_[A-Za-z0-9_-]{1,128}$/;
const file=(dir,id)=>path.join(root,dir,id+'.json');

function directory(dir='') {
  if(dir) directory();
  const p=path.join(root,dir);
  fs.mkdirSync(p,{recursive:true,mode:0o700});
  const st=fs.lstatSync(p);
  if (!st.isDirectory() || st.uid!==process.getuid() || (st.mode & 0o077)) throw Error('Unsafe data directory');
  return p;
}
function atomic(p,bytes,beforeRename=()=>{}) {
  const tmp=path.join(path.dirname(p),'.agentbell-'+randomUUID());
  const fd=fs.openSync(tmp,'wx',0o600);
  try {
    try { fs.writeFileSync(fd,bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    beforeRename();
    fs.renameSync(tmp,p);
  } catch (error) {
    try { fs.unlinkSync(tmp); } catch {}
    throw error;
  }
}
function readPrivate(p) {
  const st=fs.lstatSync(p,{throwIfNoEntry:false});
  if (!st) return null;
  if (!st.isFile() || st.uid!==process.getuid() || (st.mode & 0o077) || st.size>65536) throw Error('Unsafe record');
  return JSON.parse(fs.readFileSync(p,'utf8'));
}

// Never remember a command, whole workspace path or arbitrary URL.
function destination(input,source,env) {
  if(['trae','trae-cn','generic','gemini-app'].includes(source)) return null;
  // Never route a desktop conversation to the terminal that launched the IDE.
  if (source==='antigravity' && !/(?:^|\/)antigravity-cli\/brain\//.test(input.transcriptPath||'')) return null;
  if (env.ORCA_TERMINAL_HANDLE || env.ORCA_PANE_KEY || env.ORCA_WORKSPACE_ID)
    return handle.test(env.ORCA_TERMINAL_HANDLE) ? {type:'orca',id:env.ORCA_TERMINAL_HANDLE} : null;
  if (env.TMUX || env.STY || env.SSH_CONNECTION) return null;
  if (env.ITERM_SESSION_ID) {
    const id=env.ITERM_SESSION_ID.split(':').pop();
    return uuid.test(id) ? {type:'iterm',id} : null;
  }
  if (source!=='codex' || !uuid.test(input.session_id)) return null;
  const name=path.basename(typeof input.transcript_path==='string'?input.transcript_path:'');
  const target={type:'codex',id:input.session_id,name};
  return transcript(target,env) ? target : null;
}
function transcript(target,env=process.env) {
  if(!uuid.test(target.id) || !/^rollout-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-[a-f0-9-]{36}\.jsonl$/i.test(target.name)
    || !target.name.endsWith('-'+target.id+'.jsonl')) return null;
  const [y,m,d]=target.name.slice(8,18).split('-');
  return path.join(env.CODEX_HOME||path.join(os.homedir(),'.codex'),'sessions',y,m,d,target.name);
}
function save(event,input,options,env=process.env) {
  const id=event.source+':'+event.session;
  directory('targets');
  const p=file('targets',id);
  if(event.kind==='SessionEnd') {
    if(fs.existsSync(p)) fs.unlinkSync(p);
    return;
  }
  const target=destination(input,event.source,env);
  const label=displayName(input,options);
  const prev=readPrivate(p);
  if (prev && prev.updated>event.ts) return;
  const ref=reference(event.source,input,env,prev?.ref);
  // Avoid rewriting metadata on every tool call. An older locator is safe to expire early.
  if (prev && event.ts-prev.updated<60000 && prev.label===label &&
      JSON.stringify(prev.ref)===JSON.stringify(ref) && JSON.stringify(prev.target)===JSON.stringify(target)) return;
  atomic(p,JSON.stringify({updated:event.ts,target,label,ref}));
}
function locator(id,now=Date.now()) {
  if(!keyPattern.test(id)) return null;
  const row=readPrivate(file('targets',id));
  if(!row || !Number.isSafeInteger(row.updated) || row.updated>now+30000 || now-row.updated>=day) return null;
  const t=row.target;
  if(t && !(t.type==='orca' && handle.test(t.id) ||
    t.type==='iterm' && uuid.test(t.id) ||
    t.type==='codex' && id==='codex:'+hash(t.id) && transcript(t))) return null;
  return row;
}
function sweep(now=Date.now()) {
  const dir=directory('targets');
  for(const name of fs.readdirSync(dir)) {
    if(!name.endsWith('.json') || !keyPattern.test(name.slice(0,-5))) continue;
    const p=path.join(dir,name);
    const st=fs.lstatSync(p,{throwIfNoEntry:false});
    if(st?.isFile() && now-st.mtimeMs>=day) {
      try { if(!locator(name.slice(0,-5),now)) fs.unlinkSync(p); }
      catch(error) { if(error.code!=='ENOENT') throw error; }
    }
  }
}
module.exports={root,day,directory,atomic,readPrivate,save,sweep,locator,destination,transcript,keyPattern};
