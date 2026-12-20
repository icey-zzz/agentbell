'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {validLabel}=require('./engine.js');
const {hash}=require('./adapters.cjs');
const {logTargets}=require('./current.cjs');
const {root,sweep,locator,keyPattern,transcript}=require('./private.cjs');

function available() {
  const dir=path.join(root,'targets');
  if(!fs.existsSync(dir)) return {};
  sweep();
  const records={},owners=new Map();
  for(const f of fs.readdirSync(dir)) {
    if(!f.endsWith('.json')) continue;
    const id=f.slice(0,-5);
    if(!keyPattern.test(id)) continue;
    let row;
    try { row=locator(id); } catch { continue; }
    if(!row) continue;
    if(row.target) {
      // Reused or split terminals cannot be attributed safely to one agent.
      const key=JSON.stringify([row.target.type,row.target.id]);
      if(owners.has(key)) {
        owners.get(key).target=null;
        row.target=null;
      } else owners.set(key,row);
    }
    records[id]=row;
  }
  return records;
}
// Bind the rendered button to its exact destination, including the original
// file identity for rollouts. A reused terminal must not become a desktop link.
function logRoute(log,records) {
  if(!log) return null;
  const record=records[log.key];
  if(record && !record.target) return null;
  if(record?.target && record.target.type!=='codex') return record.target;
  return log.desktop ? {type:'codex',id:log.id} : null;
}
const binding=(target,fileId='')=>hash(JSON.stringify([target.type,target.id,fileId]));
function list(showTitles=false,logs=[],bind=false) {
  const out={},records=available();
  const titles=showTitles?require('./titles.cjs').titlesFor(records):new Map();
  for(const [id,row] of Object.entries(records)) {
    out[id]={label:validLabel(row.label)?row.label:'',type:row.target?.type||'',...titles.get(id)};
    if(bind && row.target) out[id].binding=binding(row.target);
    // A verified application hint is never a session link.
    if(bind && id.startsWith('antigravity:') && row.ref && 'antigravity:'+hash(row.ref.id)===id &&
       ['antigravity','antigravity-ide'].includes(row.ref.app)) out[id].app=row.ref.app;
    if(bind && /^trae(-cn)?:/.test(id)) out[id].app=id.split(':')[0];
  }
  for(const [id,log] of logTargets(logs)) {
    const target=logRoute(log,records);
    if(target) out[id]={type:target.type,binding:binding(target,log.fileId)};
  }
  return out;
}

// Read only the terminal GUID. Do not send text, simulate clicks or open new windows.
const selectSession = [
  'on run argv',
  'set wanted to item 1 of argv',
  'if application id "com.googlecode.iterm2" is not running then return "missing"',
  'tell application id "com.googlecode.iterm2"',
  'repeat with w in windows',
  'repeat with t in tabs of w',
  'repeat with s in sessions of t',
  'if (unique ID of s as text) is wanted then',
  'select w',
  'select t',
  'select s',
  'activate',
  'return "selected"',
  'end if',
  'end repeat',
  'end repeat',
  'end repeat',
  'end tell',
  'return "missing"',
  'end run'
].join('\n');

function invoke(program,args) {
  const r=spawnSync(program,args,{encoding:'utf8',timeout:3500,maxBuffer:262144,
    stdio:['ignore','pipe','ignore']});
  if(r.error || r.status!==0) throw Error('Target unavailable');
  return r.stdout.trim();
}
function focus(key,run=invoke,expected='') {
  const fromLog=/^log:[a-f0-9]{12}$/.test(key);
  if(fromLog ? !expected : !keyPattern.test(key)) return false;
  const records=available();
  const log=fromLog && logTargets([key]).get(key);
  const t=fromLog ? logRoute(log,records) : records[key]?.target;
  if(!t || (expected && binding(t,log?.fileId)!==expected)) return false;
  if(t.type==='codex') {
    if(!fromLog) {
      const st=fs.lstatSync(transcript(t),{throwIfNoEntry:false});
      if(!st?.isFile() || st.uid!==process.getuid() || st.nlink!==1) return false;
    }
    run('/usr/bin/open',['-b','com.openai.codex','codex://threads/'+t.id]);
    return true; // URL delivery only. The desktop client doesn't acknowledge selection.
  }
  if(t.type==='iterm') return run('/usr/bin/osascript',['-e',selectSession,'--',t.id])==='selected';
  if(t.type==='orca') {
    const cli='/Applications/Orca.app/Contents/Resources/bin/orca';
    const request=verb=>{
      const data=JSON.parse(run(cli,['terminal',verb,'--terminal',t.id,'--json']));
      return data.result||data;
    };
    const live=request('show').terminal;
    if(live?.handle!==t.id || !live.connected || live.orphaned) return false;
    const result=request('switch').focus;
    return result?.handle===t.id && result.navigated!==false;
  }
  return false;
}
module.exports={list,focus,selectSession};
