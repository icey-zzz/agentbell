'use strict';
// Observe only. Only --config and --check print diagnostics to stdout.
const fs=require('node:fs');
const path=require('node:path');
const {adapters,project,config}=require('./adapters.cjs');
const {validLabel,adapterId}=require('./engine.js');
const {manifest,translate}=require('./generic.cjs');
const store=require('./private.cjs');

function record(event,input,options={}) {
  const folder=store.directory();
  const flags=fs.constants.O_APPEND|fs.constants.O_CREAT|fs.constants.O_WRONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK;
  const fd=fs.openSync(path.join(folder,'signals.jsonl'),flags,0o600);
  try {
    const st=fs.fstatSync(fd);
    if(!st.isFile() || st.uid!==process.getuid() || st.nlink!==1 || (st.mode & 0o077)) throw Error('Unsafe feed');
    fs.writeSync(fd,JSON.stringify(event)+'\n');
  } finally { fs.closeSync(fd); }
  store.save(event,input,options);
  const status=path.join(folder,event.source+'.json');
  const prev=store.readPrivate(status);
  if (!prev?.ok || event.ts-prev.ts>=60000) {
    store.sweep();
    store.atomic(status,JSON.stringify({ok:true,ts:event.ts}));
  }
}
function main(args) {
  let source='codex',print=false,check=false;
  const opts={};
  while(args.length) {
    const flag=args.shift();
    if(flag==='--config') print=true;
    else if(flag==='--check') check=true;
    else if(flag==='--project') opts.project=true;
    else if(flag==='--source' && Object.hasOwn(adapters,args[0])) source=args.shift();
    else if((flag==='--adapter'||flag==='--name') && adapterId(args[0]) && !opts.adapter) {
      opts.adapter=args.shift();
      source='generic';
      if(flag==='--adapter') opts.manifest=manifest(opts.adapter);
    }
    else if(flag==='--label' && validLabel(args[0])) opts.label=args.shift();
    else { process.stderr.write('Invalid AgentBell option.\n'); process.exitCode=1; return; }
  }
  if((source==='generic')!==!!opts.adapter) throw Error('Missing or conflicting adapter');
  if(check && (print || source!=='generic')) throw Error('Use --check with a generic adapter');
  if(print) {console.log(JSON.stringify(config(source,opts),null,2));return;}
  // Both Google hosts use an empty JSON object for a passive hook response.
  if(source==='gemini' || source==='antigravity') process.stdout.write('{}\n');
  try {
    const raw=JSON.parse(fs.readFileSync(0,'utf8'));
    const input=source==='generic'?translate(raw,opts):raw;
    const event=project(input,Date.now(),source);
    if(check) {
      if(!event) throw Error('No match');
      console.log(JSON.stringify(event));
    } else if (event) record(event,input,opts);
  } catch {
    if(check) {process.stderr.write('No valid mapped event.\n');process.exitCode=1;return;}
    try {store.atomic(path.join(store.directory(),source+'.json'),JSON.stringify({ok:false,ts:Date.now()}));} catch {}
    process.stderr.write('AgentBell could not record a signal.\n');
  }
}
if(require.main===module) {
  try {main(process.argv.slice(2));}
  catch {process.stderr.write('Invalid adapter or options. Check the manifest and --source.\n');process.exitCode=1;}
}
module.exports={project,record};
