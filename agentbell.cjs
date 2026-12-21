#!/usr/bin/env node
'use strict';
const {providers}=require('./engine.js');
const sources=Object.keys(providers).filter(s=>s!=='generic');
const {plan,apply,doctor}=require('./settings.cjs');
const {validLabel}=require('./engine.js');

function main(args) {
  const action=args.shift()||'doctor';
  const json=args.includes('--json');
  const report=(data,message)=>console.log(json?JSON.stringify(data):message);
  if(action==='adapters') {
    const {manifest}=require('./generic.cjs');
    const entries=require('node:fs').readdirSync(require('node:path').join(__dirname,'adapters'))
      .filter(f=>f.endsWith('.json')).map(f=>f.slice(0,-5)).sort();
    const rows=entries.map(id=>({id,events:Object.keys(manifest(id).events)}));
    report(rows,rows.map(r=>r.id+' · '+r.events.join(', ')).join('\n'));
    return;
  }
  if(action==='recent' && json) {
    const hidden=new Set();
    const files=require('./current.cjs').recent(process.env,Date.now(),hidden);
    console.log(JSON.stringify(args.includes('--with-hidden-keys')?{files,hidden:[...hidden]}:files));
    return;
  }
  if(action==='targets') {
    const list=require('./focus.cjs').list(args.includes('--titles'),
      args.filter(k=>k.startsWith('log:')),args.includes('--bind'));
    report(list,JSON.stringify(list));
    return;
  }
  if(action==='focus') {
    const opened=require('./focus.cjs').focus(args[0],undefined,args.find(k=>k.startsWith('--expect='))?.slice(9));
    report({opened},opened?'已请求定位，请核对会话。':'目标不可用，请手动定位。');
    return;
  }
  const options={};
  let source,token;
  while(args.length) {
    const flag=args.shift();
    if(flag==='--json') continue;
    if(flag==='--source' && sources.includes(args[0])) source=args.shift();
    else if(flag==='--apply' && /^[a-f0-9]{64}$/.test(args[0])) token=args.shift();
    else if(flag==='--project') options.project=true;
    else if(flag==='--label' && validLabel(args[0])) options.label=args.shift();
    else throw Error('Invalid option');
  }
  if(action==='doctor') {
    const rows=(source?[source]:sources).map(doctor);
    report(rows,rows.map(x=>providers[x.source].name+' · '+(x.installed?'检测到安装':'未检测到安装')+' · '+x.state+
      (x.last?' · '+new Date(x.last).toLocaleString():'')+(x.orca?' · 已有 Orca Hook':'')).join('\n'));
    return;
  }
  if(!source || (source==='gemini-app' && (options.label || options.project)) || (options.label && options.project)) throw Error('Select a source');
  if(token) {
    const changed=apply(source,action,options,token);
    report({changed},changed?'配置已更新，请重新打开会话并检查宿主信任设置。':'无需更改。');
    return;
  }
  const change=plan(source,action,options);
  const {changed,added,removed}=change;
  const notes={
    gemini:'仅适用于 Gemini CLI。按 Esc 后宿主可能不发送取消事件。',
    antigravity:'全局配置由 IDE、App 和 CLI 共用。隐藏已识别的子任务，不推测审批。',
    pi:'写入一个 Pi 扩展。Pi 1.10+ 请在接入或卸载后 /reload。不会替你回答问题。',
    'gemini-app':'实验性。仅观察正在运行的 Gemini 是否显示停止按钮，需手动允许 macOS 辅助功能。不会读取聊天正文或保存窗口内容。',
    trae:'请在 TRAE 中启用全局 Hook，避免同时导入相同的 Claude Hook。',
    'trae-cn':'请在 TRAE CN 中启用全局 Hook，避免同时导入相同的 Claude Hook。'
  };
  const summary=[providers[source].name+' · '+change.p,
    added.length?notes[source]:'',
    added.length && !change.installed?'未检测到宿主，保存配置不会安装应用。':'',
    removed.length?'− '+removed.join(', '):'',
    added.length?'＋ '+added.join(', '):'',
    added.length?change.command:'',
    change.forget?'仅清理本地安装记录。原配置中已被编辑或重复的 Hook 保持不变。':
      changed?'仅变更上列 AgentBell 接入项。已存在的配置会先备份。':'无需更改。',
    action==='uninstall' && change.meta && removed.length<Object.keys(change.owned||{}).length?
      '未能匹配的条目请在宿主中手动核对。':''
  ].filter(Boolean).join('\n');
  report({changed,summary,token:change.token},summary+(changed?'\n确认后以相同参数追加 --apply '+change.token:''));
}
if(require.main===module) {
  try {main(process.argv.slice(2));}
  catch {
    console.error('操作未完成，请检查配置格式、权限、重复接入或预览后发生的变更。请重新预览。\nnode agentbell.cjs doctor | setup | uninstall --source '+sources.join('|')+' [--project | --label NAME] [--apply HASH]');
    process.exitCode=1;
  }
}
module.exports={main};
