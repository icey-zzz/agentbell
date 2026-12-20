'use strict';
// An adapter is data. Never evaluate code, templates or paths from the host payload.
const fs=require('node:fs');
const path=require('node:path');
const {adapterId,providers}=require('./engine.js');
const allowed=['session_id','hook_event_name','tool_name','tool_use_id','request_id','turn_id','agent_id'];
function manifest(name) {
  if(!adapterId(name)) throw Error('Invalid adapter name');
  const file=path.join(__dirname,'adapters',name+'.json');
  const st=fs.lstatSync(file);
  if(!st.isFile() || st.size>32768) throw Error('Invalid manifest file');
  const m=JSON.parse(fs.readFileSync(file,'utf8'));
  if(m.version!==1 || !m.fields?.session_id || !m.fields.hook_event_name ||
    !m.events || typeof m.events!=='object' || Array.isArray(m.events) ||
    !Object.keys(m.events).length || Object.keys(m).some(k=>!['version','fields','events'].includes(k)))
    throw Error('Invalid adapter');
  for(const [key,field] of Object.entries(m.fields)) {
    if(!allowed.includes(key) || typeof field!=='string' || field.length>128 ||
      field.split('.').some(k=>!/^[_a-zA-Z][\w-]*$/.test(k) || ['constructor','prototype','__proto__'].includes(k)))
      throw Error('Invalid field');
  }
  for(const [raw,kind] of Object.entries(m.events))
    if(!/^[\w.:-]{1,80}$/.test(raw) || !providers.generic.events.includes(kind)) throw Error('Invalid event');
  return m;
}
function translate(raw,{adapter,manifest:m}) {
  const out={adapter};
  for(const key of allowed) {
    const field=m?m.fields[key]:key;
    if(!field) continue;
    let node=raw;
    for(const part of field.split('.'))
      node=node && typeof node==='object' && Object.hasOwn(node,part)?node[part]:undefined;
    if(typeof node==='string' && node.length<=512) out[key]=node;
  }
  if(m) {
    if(!out.hook_event_name || !Object.hasOwn(m.events,out.hook_event_name)) return null;
    out.hook_event_name=m.events[out.hook_event_name];
  }
  return out;
}
module.exports={manifest,translate};
