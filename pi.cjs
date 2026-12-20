'use strict';
// Pi loads this module in the extension host, even if AgentBell is closed.
// Keep callbacks synchronous, read only event metadata and never return a decision.
const {project}=require('./adapters.cjs');
const {record}=require('./hook.cjs');
function extension(options) {
  return [
    "import { createRequire } from 'node:module';",
    'export default function agentbell(pi) {',
    '  const load = createRequire('+JSON.stringify(__filename)+');',
    '  try { load("./pi.cjs").register(pi, '+JSON.stringify(options)+'); }',
    '  catch { /* AgentBell may have moved. Leave Pi available. */ }',
    '}',''
  ].join('\n');
}
function register(pi,options={},write=record) {
  const failed=new Set();
  function on(name,kind) {
    pi.on(name,(event,ctx)=>{
      try {
        const session_id=ctx.sessionManager.getSessionId();
        const hook_event_name=typeof kind==='string'?kind:kind(event,session_id);
        if(!hook_event_name) return;
        const input={session_id,hook_event_name,cwd:ctx.cwd,
          session_title:ctx.sessionManager.getSessionName?.(),
          tool_name:event.toolName,tool_use_id:event.toolCallId};
        const signal=project(input,Date.now(),'pi');
        if(signal) write(signal,input,options);
      } catch { /* A broken observer must not interrupt Pi. */ }
    });
  }
  on('session_start','SessionStart');
  on('agent_start',(_,id)=>{failed.delete(id);return 'UserPromptSubmit';});
  on('tool_execution_start','PreToolUse');
  on('tool_execution_end',e=>e.isError?'PostToolUseFailure':'PostToolUse');
  on('ui_prompt_start','InputPrompt');
  on('ui_prompt_end','ElicitationResult');
  on('turn_end',(e,id)=>{
    if(e.message?.stopReason==='error') failed.add(id);
    else failed.delete(id);
  });
  // agent_end can precede retry, compaction and queued follow-ups.
  on('agent_settled',(e,id)=>{
    const error=failed.delete(id);
    return e.aborted?'Interrupt':error?'StopFailure':'Stop';
  });
  on('session_shutdown',(_,id)=>{failed.delete(id);return 'SessionEnd';});
}
module.exports={extension,register};
