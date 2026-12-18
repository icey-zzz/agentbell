'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const {validLabel} = require('./engine.js');

const shared = ['UserPromptSubmit','PreToolUse','PermissionRequest','PostToolUse',
  'PreCompact','PostCompact','SubagentStart','SubagentStop','Stop','Interrupt','SessionEnd'];
const adapters = {
  codex: {name:'Codex', hooks:shared, kind:input=>input.hook_event_name},
  claude: {
    name:'Claude Code',
    hooks:[...shared,'Notification','PostToolUseFailure','StopFailure','ElicitationResult'],
    kind(input) {
      if (input.hook_event_name!=='Notification') return input.hook_event_name;
      // idle_prompt is commonly sent after a normal turn. Never infer a question from prose.
      if (input.notification_type==='permission_prompt') return 'PermissionPrompt';
      if (['elicitation_dialog','elicitation_url_dialog'].includes(input.notification_type)) return 'InputPrompt';
      return null;
    }
  }
};
const hash = value => typeof value==='string' && value.length
  ? crypto.createHash('sha256').update(value).digest('hex').slice(0,12) : '';
const confidence = kind => ['PermissionPrompt','InputPrompt'].includes(kind)
  ? 'prompt' : kind==='PermissionRequest' ? 'possible' : 'observed';

function project(input,ts=Date.now(),source='codex') {
  if (!Object.hasOwn(adapters,source)) return null;
  const adapter=adapters[source];
  const session=hash(input?.session_id);
  if (!session || !adapter.hooks.includes(input.hook_event_name)) return null;
  const kind=adapter.kind(input);
  if (!kind) return null;
  return {agentbell:2,source,session,ts,kind,confidence:confidence(kind),
    turn:hash(input.turn_id),agent:hash(input.agent_id),tool:hash(input.tool_name),
    call:hash(input.tool_use_id),request:hash(input.request_id)};
}

function displayName(input,options) {
  const name=options.label || (options.project && typeof input.cwd==='string' && path.basename(input.cwd));
  return validLabel(name) && !['.','..'].includes(name) ? name : '';
}

function config(source,options={}) {
  const quote = s => "'" + s.replaceAll("'", "'\\''") + "'";
  const argv=[process.execPath,require.resolve('./hook.cjs'),'--source',source];
  if (options.label) argv.push('--label',options.label);
  else if (options.project) argv.push('--project');
  const command=argv.map(quote).join(' ');
  const hooks={};
  for (const event of adapters[source].hooks) {
    const group={hooks:[{type:'command',command,timeout:3}]};
    if(event==='Notification') group.matcher='^(permission_prompt|elicitation_dialog|elicitation_url_dialog)$';
    hooks[event]=[group];
  }
  return {hooks};
}
module.exports={adapters,hash,project,displayName,config};
