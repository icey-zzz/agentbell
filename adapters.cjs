'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const {validLabel,providers}=require('./engine.js');

const geminiEvents = {
  SessionStart:'SessionStart', BeforeAgent:'UserPromptSubmit', BeforeTool:'PreToolUse',
  AfterTool:'PostToolUse', AfterAgent:'Stop', PreCompress:'PreCompress',
  Notification:'PermissionPrompt', SessionEnd:'SessionEnd'
};
const adapters = {
  codex: {hooks:providers.codex.events, kind:input=>input.hook_event_name},
  claude: {
    hooks:[...providers.codex.events,'SessionStart','Notification','PostToolUseFailure','StopFailure','ElicitationResult'],
    kind(input) {
      // Compaction continues the same turn and must not clear a pending request.
      if (input.hook_event_name==='SessionStart' && input.source==='compact') return null;
      if (input.hook_event_name!=='Notification') return input.hook_event_name;
      // idle_prompt is commonly sent after a normal turn. Never infer a question from prose.
      if (input.notification_type==='permission_prompt') return 'PermissionPrompt';
      if (['elicitation_dialog','elicitation_url_dialog'].includes(input.notification_type)) return 'InputPrompt';
      return null;
    }
  },
  gemini: {
    hooks:Object.keys(geminiEvents),
    kind(input) {
      const event=input.hook_event_name;
      if(event==='Notification' && input.notification_type!=='ToolPermission') return null;
      if(event==='AfterTool' && input.tool_response?.error) return 'PostToolUseFailure';
      return geminiEvents[event];
    }
  },
  antigravity: {
    hooks:['SessionStart','PreInvocation','PostInvocation','PreToolUse','PostToolUse','Stop'],
    kind(input) {
      const event=input.hookEventName;
      if(event==='PostToolUse' && input.error) return 'PostToolUseFailure';
      if(event!=='Stop') return event;
      if(input.error || input.terminationReason==='ERROR') return 'StopFailure';
      if(input.fullyIdle===false) return 'BackgroundWork';
      if(input.fullyIdle!==true) return null;
      return input.terminationReason==='USER_CANCELED'?'Interrupt':'Stop';
    }
  }
};
for(const [key,adapter] of Object.entries(adapters)) adapter.name=providers[key].name;
const hash = value => typeof value==='string' && value.length
  ? crypto.createHash('sha256').update(value).digest('hex').slice(0,12) : '';
const confidence = kind => ['PermissionPrompt','InputPrompt'].includes(kind)
  ? 'prompt' : kind==='PermissionRequest' ? 'possible' : 'observed';

function project(input,ts=Date.now(),source='codex') {
  if (!Object.hasOwn(adapters,source)) return null;
  const adapter=adapters[source];
  const ag=source==='antigravity', gemini=source==='gemini';
  // Antigravity's subagents have their own conversationId. A child Stop must not end its parent.
  const session=hash(ag?input?.conversationId:input?.session_id);
  if (!session || !adapter.hooks.includes(ag?input.hookEventName:input.hook_event_name)) return null;
  const kind=adapter.kind(input);
  if (!kind || !providers[source].events.includes(kind)) return null;
  const tool=ag?input.toolCall?.name:input.tool_name;
  const call=ag?input.toolCall?.id:gemini?input.tool_call_id:input.tool_use_id;
  return {agentbell:2,source,session,ts,kind,confidence:confidence(kind),
    turn:hash(ag?'':input.turn_id),agent:hash(ag?'':input.agent_id),tool:hash(tool),
    call:hash(call),request:hash(ag?'':input.request_id)};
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
    const handler={type:'command',command,timeout:source==='gemini'?3000:3};
    if(source==='antigravity') {
      // Tool hooks use matcher groups. Lifecycle hooks take commands directly.
      hooks[event]=event.endsWith('ToolUse')?[{matcher:'*',hooks:[handler]}]:[handler];
      continue;
    }
    const group={hooks:[handler]};
    if(source==='gemini') {
      handler.name='AgentBell-'+event;
    } else if(event==='Notification') group.matcher='^(permission_prompt|elicitation_dialog|elicitation_url_dialog)$';
    hooks[event]=[group];
  }
  return source==='antigravity'?{agentbell:hooks}:{hooks};
}
module.exports={adapters,hash,project,displayName,config};
