'use strict';
// Local metadata only. This module never uses prompt, preview or tool fields.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const {hash}=require('./adapters.cjs');
const {cleanTitle,threadTitles}=require('./menu-model.js');

const uuid=id=>typeof id==='string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id);
const apps=['antigravity','antigravity-ide','antigravity-cli'];
const google=()=>path.join(os.homedir(),'.gemini');
function projects(source,env) {
  return source==='claude' ? path.join(env.CLAUDE_CONFIG_DIR||path.join(os.homedir(),'.claude'),'projects') :
    path.join(google(),'tmp');
}

// Stored only with the expiring private locator, independently of terminal routing.
// Hash the project component: Claude's directory names can encode the entire cwd.
function reference(source,input,env,previous) {
  if(source==='pi') {
    const title=cleanTitle(input.session_title);
    return title ? {custom:title} : undefined;
  }
  const id=source==='antigravity'?input.conversationId:input.session_id;
  if(!uuid(id)) return;
  const ref={id};
  if(source==='codex') return ref;
  if(source==='antigravity') {
    const log=input.transcriptPath;
    const app=apps.find(a=>{
      const dir=path.join(google(),a,'brain',id);
      return log ? log===path.join(dir,'.system_generated/logs/transcript.jsonl') : input.artifactDirectoryPath===dir;
    });
    if(app) return {id,app};
    return !log && !input.artifactDirectoryPath && previous?.id===id ? previous : undefined;
  }
  const file=input.transcript_path;
  if(source==='claude') {
    // Only the documented, explicitly assigned SessionStart title is a fallback.
    const custom=input.hook_event_name==='SessionStart' ? cleanTitle(input.session_title) :
      previous?.id===id && cleanTitle(previous.custom);
    if(custom) ref.custom=custom;
  }
  if(!file && previous?.id===id && previous.project) {
    ref.project=previous.project;
    if(previous.file) ref.file=previous.file;
  } else if(typeof file==='string' && path.isAbsolute(file) && path.normalize(file)===file) {
    const parts=path.relative(projects(source,env),file).split(path.sep);
    if(parts[0] && parts[0]!=='..') {
      if(source==='claude' && parts.length===2 && parts[1]===id+'.jsonl') ref.project=hash(parts[0]);
      if(source==='gemini' && parts.length===3 && parts[1]==='chats' && /^session-[\w-]+\.jsonl?$/.test(parts[2])) {
        ref.project=hash(parts[0]);
        ref.file=hash(parts[2]);
      }
    }
  }
  return ref.project || ref.custom ? ref : undefined;
}

function checked(file,dir=false) {
  const s=fs.lstatSync(file);
  if(s.uid!==process.getuid() || !(dir?s.isDirectory():s.isFile() && s.nlink===1)) throw Error('Unsafe title source');
  return s;
}
function unique(dir,digest) {
  checked(dir,true);
  const hits=fs.readdirSync(dir).filter(name=>hash(name)===digest);
  if(hits.length!==1) throw Error('No unique match');
  return path.join(dir,hits[0]);
}

// Bound I/O on large logs. Keep complete records at the beginning and end.
function read(file,limit,head=0) {
  checked(file);
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try {
    const stat=fs.fstatSync(fd);
    if(!stat.isFile() || stat.uid!==process.getuid() || stat.nlink!==1) throw Error('Unsafe title source');
    const part=(pos,n)=>{
      const data=Buffer.alloc(n);
      if(fs.readSync(fd,data,0,n,pos)!==n) throw Error('Short read');
      return data.toString('utf8');
    };
    if(stat.size<=limit) return part(0,stat.size);
    if(file.endsWith('.json')) return '';
    const first=head?part(0,head):'';
    const last=part(stat.size-limit,limit);
    return first.slice(0,first.lastIndexOf('\n')+1)+(last.includes('\n')?last.slice(last.indexOf('\n')+1):'');
  } finally { fs.closeSync(fd); }
}
function claudeTitle(text,ref) {
  let custom=cleanTitle(ref.custom),automatic='';
  for(const line of text.split('\n')) {
    if(!line.includes('"custom-title"') && !line.includes('"ai-title"')) continue;
    let row;
    try { row=JSON.parse(line); } catch { continue; }
    if(row?.sessionId!==ref.id) continue;
    if(row.type==='custom-title') custom=cleanTitle(row.customTitle);
    if(row.type==='ai-title') automatic=cleanTitle(row.aiTitle);
  }
  return custom||automatic;
}
function geminiSummary(text,id,legacy) {
  const lines=legacy?[text]:text.split('\n');
  const header=JSON.parse(lines[0]);
  if(header?.sessionId!==id || header.type) return '';
  let summary=cleanTitle(header.summary);
  for(let i=1;i<lines.length;i++) {
    const line=lines[i];
    if(!line.includes('"$set"') && !line.includes('"sessionId"')) continue;
    let record;
    try { record=JSON.parse(line); } catch { continue; }
    if(!record || record.type) continue;
    const update=record.$set||record;
    if(!update || typeof update!=='object') continue;
    if(Object.hasOwn(update,'sessionId') && update.sessionId!==id) return '';
    if(record.$set && Object.hasOwn(update,'summary')) summary=cleanTitle(update.summary);
  }
  return summary;
}

function localName(source,ref,env,cache) {
  if(!ref.project) return source==='claude'?cleanTitle(ref.custom):'';
  const root=projects(source,env),key=source+':'+ref.project;
  let dir=cache.get(key);
  if(!dir) {
    checked(path.dirname(root),true);
    dir=unique(root,ref.project);
    checked(dir,true);
    cache.set(key,dir);
  }
  if(source==='claude') return claudeTitle(read(path.join(dir,ref.id+'.jsonl'),256*1024,65536),ref);
  const file=unique(path.join(dir,'chats'),ref.file);
  if(!/^session-[\w-]+\.jsonl?$/.test(path.basename(file))) return '';
  const legacy=file.endsWith('.json');
  return geminiSummary(read(file,legacy?2*1024*1024:256*1024,65536),ref.id,legacy);
}

// Read only the title column from the host's existing index. No SQLite shell
// startup file, user-controlled SQL, command-line IDs or AgentBell database.
function antigravity(app,ids) {
  const dir=path.join(google(),app),db=path.join(dir,'conversation_summaries.db');
  checked(google(),true);
  checked(dir,true);
  const stat=checked(db);
  // Avoid creating sidecars for a dormant WAL database. For live WAL readers
  // use SQLite's locking, and only when the host already owns both sidecars.
  const wal=fs.existsSync(db+'-wal');
  if(wal) { checked(db+'-wal'); checked(db+'-shm'); }
  const uri=pathToFileURL(db).href+'?mode=ro'+(wal?'':'&immutable=1');
  const input='PRAGMA trusted_schema=OFF; SELECT conversation_id, title FROM conversation_summaries WHERE conversation_id IN ('+
    ids.map(id=>"'"+id+"'").join(',')+');';
  const result=spawnSync('/usr/bin/sqlite3',['-batch','-init','/dev/null','-readonly','-json',uri],
    {input,encoding:'utf8',timeout:450,maxBuffer:262144});
  if(result.status!==0) return [];
  if(!wal && (fs.existsSync(db+'-wal') || stat.mtimeMs!==checked(db).mtimeMs)) return [];
  return JSON.parse(result.stdout||'[]');
}

function titlesFor(records,env=process.env) {
  const result=new Map(),codex=new Set(),groups=new Map(),cache=new Map();
  for(const [key,row] of Object.entries(records)) {
    const source=key.split(':')[0];
    const ref=row.ref || (row.target?.type==='codex'?row.target:null);
    if(source==='pi' && cleanTitle(ref?.custom)) result.set(key,{title:cleanTitle(ref.custom)});
    if(!uuid(ref?.id) || source+':'+hash(ref.id)!==key) continue;
    if(source==='codex') codex.add(ref.id);
    else if(source==='antigravity' && apps.includes(ref.app)) {
      if(!groups.has(ref.app)) groups.set(ref.app,new Set());
      groups.get(ref.app).add(ref.id);
    } else if(source==='claude' || source==='gemini') {
      let title='';
      try { title=localName(source,ref,env,cache); }
      catch { if(source==='claude') title=cleanTitle(ref.custom); }
      if(title) result.set(key,source==='gemini'?{title,summary:true}:{title});
    }
  }
  if(codex.size) {
    try {
      const dir=env.CODEX_HOME||path.join(os.homedir(),'.codex');
      checked(dir,true);
      const text=read(path.join(dir,'session_index.jsonl'),2*1024*1024);
      for(const [id,title] of threadTitles(text,codex)) result.set('codex:'+hash(id),{title});
    } catch { /* Missing optional metadata must not break navigation. */ }
  }
  for(const [app,ids] of groups) {
    try {
      for(const row of antigravity(app,[...ids])) {
        const title=cleanTitle(row.title);
        if(title && ids.has(row.conversation_id)) result.set('antigravity:'+hash(row.conversation_id),{title});
      }
    } catch { /* Older or busy host index. */ }
  }
  return result;
}
module.exports={reference,titlesFor};
