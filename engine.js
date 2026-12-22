'use strict';

// Pure, dependency-free. Feed events in file order, separately for each session.
const AgentBell = (() => {
  const labels = {
    UserPromptSubmit: '收到新任务', PreToolUse: '准备调用工具',
    PermissionRequest: '发起授权请求', PostToolUse: '工具已返回',
    PreCompact: '开始压缩上下文', PostCompact: '上下文压缩结束',
    SubagentStart: '子任务启动', SubagentStop: '子任务结束',
    Stop: '主任务停止输出', Interrupt: '本轮被中断', SessionEnd: '会话已关闭',
    PermissionPrompt: '已出现授权提示', InputPrompt: '已出现交互提示', ElicitationResult:'交互已回应',
    ReviewPrompt:'等待文档审阅', BrowserPrompt:'等待浏览器交互',
    LimitReached:'本轮达到执行上限', StopFailure:'本轮执行失败', PostToolUseFailure:'工具执行失败',
    SessionStart:'会话已打开', PreCompress:'开始压缩上下文', PreInvocation:'模型开始处理',
    PostInvocation:'模型返回，等待后续步骤', BackgroundWork:'仍有后台任务',
    task_started: '本轮开始', task_complete: '本轮结束', turn_aborted: '本轮中断',
    item_completed: '记录新进度', token_count: '用量更新'
  };
  const hooks = ['UserPromptSubmit','PreToolUse','PermissionRequest','PostToolUse',
    'PreCompact','PostCompact','SubagentStart','SubagentStop','Stop','Interrupt','SessionEnd'];
  // Only these normalized events may be emitted by each host, even when importing files.
  const traeEvents=['SessionStart','UserPromptSubmit','PreToolUse','PostToolUse','Stop',
    'PermissionPrompt','InputPrompt','ReviewPrompt','BrowserPrompt'];
  const genericEvents=[...hooks,'SessionStart','PermissionPrompt','InputPrompt','ReviewPrompt',
    'BrowserPrompt','ElicitationResult','StopFailure','PostToolUseFailure','BackgroundWork'];
  const providers = {
    codex:{name:'Codex',mark:'⌘',events:hooks},
    claude:{name:'Claude Code',mark:'✳',events:[...hooks,'SessionStart','PermissionPrompt','InputPrompt',
      'ElicitationResult','StopFailure','PostToolUseFailure']},
    gemini:{name:'Gemini CLI',mark:'✦',events:['SessionStart','SessionEnd','UserPromptSubmit',
      'PreToolUse','PostToolUse','PostToolUseFailure','PermissionPrompt','PreCompress','Stop']},
    antigravity:{name:'Antigravity',mark:'△',events:['SessionStart','PreInvocation','PostInvocation',
      'PreToolUse','PostToolUse','PostToolUseFailure','BackgroundWork','Stop','StopFailure','LimitReached','Interrupt']},
    pi:{name:'Pi',mark:'π',events:['SessionStart','UserPromptSubmit','PreToolUse','PostToolUse',
      'PostToolUseFailure','InputPrompt','ElicitationResult','Stop','StopFailure','Interrupt','SessionEnd']},
    trae:{name:'TRAE',mark:'T',events:traeEvents},
    'trae-cn':{name:'TRAE CN',mark:'T',icon:'trae',events:traeEvents},
    'gemini-app':{name:'Gemini 桌面端',mark:'✦',icon:'gemini',events:[]}, // Native, memory only.
    generic:{name:'通用 Hook',mark:'◇',icon:'agentbell',events:genericEvents}
  };
  const adapterId=s=>typeof s==='string' && /^[a-z][a-z0-9-]{0,31}$/.test(s) && !Object.hasOwn(providers,s);
  const prompts=['PermissionPrompt','InputPrompt','ReviewPrompt','BrowserPrompt'];
  function sourceName(source,e) {
    if(source==='generic' && adapterId(e?.adapter)) return 'Hook · '+e.adapter;
    if(source==='antigravity') return 'Antigravity'+({ide:' IDE',app:' App',cli:' CLI'}[e?.surface]||'')+(e?.child?' · 子任务':'');
    return Object.hasOwn(providers,source)?providers[source].name:'未知来源';
  }
  const interruptions = ['Interrupt','turn_aborted'];
  const finished = ['Stop', 'SessionEnd', 'task_complete', ...interruptions];
  const maxAge = 120000;
  // A public display name must be provided explicitly, never inferred from cwd.
  const validLabel = label => typeof label === 'string' && /^[\p{L}\p{N}_. -]{1,32}$/u.test(label) && label.trim() === label;

  // A user fork also has forked_from_id. Only explicit child metadata counts.
  function codexChild(p) {
    return !!(p?.source?.subagent || p?.source==='subagent' || p?.thread_source==='subagent' ||
      p?.thread_source==='guardian_review' || p?.parent_thread_id || p?.agent_role || p?.agent_nickname);
  }
  function childHeader(text) {
    const end=text.indexOf('\n');
    if(end<0 || end>128*1024) return false;
    try {
      const row=JSON.parse(text.slice(0,end));
      return row?.type==='session_meta' && codexChild(row.payload);
    } catch {return false;}
  }

  // Extract only metadata. Do not search user or assistant text for signals.
  function parse(text) {
    const groups = new Map();
    let skipped = 0;
    let partial = false;
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      let row;
      try { row = JSON.parse(line); } catch {
        if (i === lines.length - 1) partial = true;
        else skipped++;
        continue;
      }
      let e, key;
      if (row?.agentbell === 1 && hooks.includes(row.kind) ||
          row?.agentbell === 2 && typeof row.source==='string' && Object.hasOwn(providers,row.source) &&
          providers[row.source].events.includes(row.kind)) {
        if (typeof row.session !== 'string' || !/^[0-9a-f]{12}$/.test(row.session)) { skipped++; continue; }
        const id = v => typeof v === 'string' && /^[a-f0-9]{12}$/.test(v) ? v : '';
        const source = row.agentbell===1 ? 'codex' : row.source;
        key = source+':'+row.session;
        e = { source, kind: row.kind, ts: row.ts, agent: id(row.agent), turn: id(row.turn), tool: id(row.tool),
          call:id(row.call),request:id(row.request) };
        if (row.agentbell===1 && validLabel(row.label)) e.label = row.label;
        if(source==='generic') {
          if(!adapterId(row.adapter)) {skipped++;continue;}
          e.adapter=row.adapter;
        }
        if(source==='antigravity' || source==='codex' && row.agentbell===2) {
          if(row.child===true) e.child=true;
        }
        if(source==='antigravity') {
          if(['app','ide','cli'].includes(row.surface)) e.surface=row.surface;
        }
      } else if (row?.type === 'event_msg') {
        const p = row.payload;
        let kind = p?.type;
        if (kind === 'turn_started') kind = 'task_started';
        if (kind === 'turn_complete') kind = 'task_complete';
        if (!['task_started','task_complete','turn_aborted','item_completed','token_count'].includes(kind)) continue;
        key = 'rollout';
        e = { kind, ts: Date.parse(row.timestamp), turn: typeof p.turn_id === 'string' ? p.turn_id : '' };
      } else continue;
      if (!Number.isSafeInteger(e.ts) || e.ts <= 0 || e.ts > 8640000000000000) { skipped++; continue; }
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(e);
    }
    return { groups, skipped, partial };
  }

  const day=86400000;
  const attention = ['wait','verify','failed'];
  const priority=[...attention,'busy','interrupted','done','unknown'];
  // A display filter only. Never expire a request, change its outcome or
  // discard its reminder just because a session left the first tab.
  const isActive=row=>!row.muted && (row.reminder || row.state==='busy' ||
    row.state==='wait' || row.state==='verify' || row.state==='failed' || row.unread===true);
  const windows={idle:[5,15,30,60],keep:[30,120,1440],limit:[3,5,8]};
  function listPreferences(values) {
    const choice=(key,fallback)=>windows[key].includes(values?.[key])?values[key]:fallback;
    return {idle:choice('idle',15),keep:choice('keep',120),limit:choice('limit',5)};
  }

  // A mark applies to one outcome or request, never to an entire thread.
  // Only anonymous native session keys and timestamps may survive a restart.
  class SessionList {
    constructor(saved=[],now=Date.now()) {
      this.marks=new Map();
      if(Array.isArray(saved)) for(const entry of saved) {
        if(!Array.isArray(entry)) continue;
        const [id,state,ts]=entry;
        if(this.storable(id) && ['done','failed','verify','unknown'].includes(state) &&
          Number.isSafeInteger(ts) && ts<=now+30000 && ts>now-day) this.marks.set(id,{state,ts});
      }
    }
    storable(id) {
      const match=typeof id==='string' && /^([a-z-]+):[a-f0-9]{12}$/.exec(id);
      return !!match && Object.hasOwn(providers,match[1]) && providers[match[1]].events.length>0;
    }
    records(now) {
      const records=[];
      for(const [id,{state,ts}] of this.marks) {
        if(now-ts>=day) this.marks.delete(id);
        else if(this.storable(id)) records.push([id,state,ts]);
      }
      return records;
    }
    mark(row) {
      if(!row?.closable || !row.ts || row.reminder || row.muted) return false;
      this.marks.set(row.id,{state:row.state,ts:row.ts});
      return true;
    }
    // Only decorate freshly classified rows. The underlying feed is untouched.
    include(row,now,prefs) {
      const {state,ts}=row;
      const age=now-ts;
      if(!ts || age>=day || state==='interrupted') return false;
      if(state==='done' && (row.closedOnly || age>=prefs.keep*60000)) return false;
      if(state==='unknown' && age>=prefs.idle*60000) return false;
      row.unread=state==='done' || state==='failed';
      row.closable=row.unread || state==='unknown' ||
        (state==='verify' && row.pending?.length===1);
      const mark=this.marks.get(row.id);
      return !row.closable || !mark || mark.state!==state || ts>mark.ts;
    }
  }
  const compare=(a,b)=>priority.indexOf(a.state)-priority.indexOf(b.state) ||
    (attention.includes(a.state)?a.ts-b.ts:b.ts-a.ts);

  function classify(events, now = Date.now()) {
    let turn='', end=false, started=false, last, compacting=false, failure, interrupted;
    let progress,completedAt,piTurn=false,settled=false;
    const children=new Set(), pending=[], history=[];
    const finishedTurns=new Set(), calls=new Map(), returned=new Set();
    function candidates(e,kind) {
      const pool=pending.filter(p=>p.input===kind && (!e.agent || !p.agent || p.agent===e.agent));
      for(const key of ['request','call']) {
        if(!e[key]) continue;
        const matched=pool.filter(p=>p[key]===e[key]);
        if(matched.length) return matched;
      }
      return pool.filter(p=>(!p.tool || !e.tool || p.tool===e.tool) &&
        (!p.request || !e.request || p.request===e.request) &&
        (!p.call || !e.call || p.call===e.call));
    }
    function settle(e,input) {
      const matches=candidates(e,input);
      const unknownTool=e.source==='gemini' && !matches[0]?.tool;
      const competing=!input && matches.length===1 && !matches[0].call && !matches[0].request &&
        [...calls.values()].filter(name=>!e.tool || unknownTool || name===e.tool).length>1;
      if(matches.length===1 && !competing) pending.splice(pending.indexOf(matches[0]),1);
      else for(const p of matches) p.uncertain=true;
    }
    function request(e) {
      const input=['InputPrompt','ReviewPrompt','BrowserPrompt'].includes(e.kind);
      const prompt=e.kind!=='PermissionRequest';
      // Gemini CLI can omit both identifiers on a permission notification.
      if(e.source==='gemini' && !e.tool && calls.size===1) e={...e,tool:calls.values().next().value};
      const options=candidates(e,input);
      if(!prompt && !e.call && e.tool) {
        const same=[...calls].filter(([,name])=>name===e.tool);
        if(same.length===1) e={...e,call:same[0][0]};
      }
      const exact=options.find(p=>(e.request && p.request===e.request) || (e.call && p.call===e.call));
      // Notification events often omit tool_name and call ID. Bind a prompt only to a unique candidate.
      const existing=exact || (prompt && options.length===1 ? options[0] : null);
      if(existing) {
        if(prompt && existing.uncertain) {
          existing.uncertain=false;
          existing.prompt=e.ts;
        }
        if(prompt && !existing.prompt) existing.prompt=e.ts;
        return;
      }
      const id=JSON.stringify([turn,e.ts,e.kind,e.request,e.call,e.tool,e.agent]);
      if(pending.some(p=>p.id===id && (prompt || e.request || e.call))) return;
      pending.push({...e,id,input,prompt:prompt?e.ts:0});
    }
    for (const e of events) {
      const k=e.kind;
      if(!Object.hasOwn(labels,k)) continue;
      // Pi commands can open dialogs even between model turns. Restoring a
      // settled outcome must not produce a second unread completion.
      const piDialog=e.source==='pi' && last?.kind!=='SessionEnd' &&
        (k==='InputPrompt' || (k==='ElicitationResult' && pending.some(p=>p.input)));
      const child=k==='SubagentStart'||k==='SubagentStop';
      if(k==='UserPromptSubmit'||k==='task_started'||k==='SessionStart'||(k==='PreInvocation' && end)) {
        if(e.turn && finishedTurns.has(e.turn)) continue;
        if(turn && turn!==e.turn) finishedTurns.add(turn);
        turn=e.turn||'';
        // A new turn must not inherit an aborted turn's child list or clock.
        if(interrupted) children.clear();
        interrupted=null;
        progress=k==='task_started'?{start:e.ts}:undefined;
        completedAt=undefined;
        started=true;
        end=compacting=false;
        pending.length=0;
        settled=false;
        failure=null;
        calls.clear();
        returned.clear();
      } else if(!child) {
        if(turn && e.turn && e.turn!==turn) continue;
        if(!turn && e.turn) turn=e.turn;
        if((k==='item_completed'||k==='token_count') && (!started||end)) continue;
        if(end && !piDialog && !finished.includes(k) && k!=='PreCompact' && k!=='PostCompact') continue;
      }
      if(e.source==='pi' && !piDialog) piTurn=k!=='SessionStart' && !finished.includes(k);
      // Preserve the first explicit terminal outcome across routine cleanup signals.
      if(interruptions.includes(k) && !interrupted && !['StopFailure','LimitReached'].includes(failure?.kind)) interrupted=e;
      if(progress) {
        if(k==='item_completed') progress.activity=e.ts;
        if(k==='token_count' && !progress.activity) progress.usage=e.ts;
        if(k==='task_complete' || k==='turn_aborted') progress.end=interrupted?.ts || progress.end || e.ts;
      }
      if(k==='SubagentStart') children.add(e.agent||'?');
      if(k==='SubagentStop') children.delete(e.agent||'?');
      const trae=e.source==='trae' || e.source==='trae-cn';
      const mappedTool=trae || e.source==='generic';
      if(mappedTool && e.call && (prompts.includes(k) || k==='PermissionRequest') && returned.has(e.call)) continue;
      if(k==='PreToolUse') {
        if(e.call) calls.set(e.call,e.tool);
        else if(e.source==='gemini') calls.set(Symbol(),e.tool);
      }
      if(k==='PreCompact') compacting=true;
      if(k==='PostCompact') compacting=false;
      if(k==='PermissionRequest'||prompts.includes(k)) {
        settled=false;
        request(e);
      }
      const awaiting=pending.length;
      if(k==='PostToolUse' || k==='PostToolUseFailure') {
        if(mappedTool && e.call) returned.add(e.call);
        if(trae) {
          // Asynchronous TRAE notifications can lack tool IDs. A later result
          // for some other tool isn't enough to clear an unidentified prompt.
          for(const p of candidates(e,false)) if(!p.call || !e.call) p.uncertain=true;
          if(e.call) {
            const hits=pending.filter(p=>!p.input && p.call===e.call);
            if(hits.length===1) pending.splice(pending.indexOf(hits[0]),1);
          }
        } else settle(e,false);
        if(e.call && mappedTool) {
          const matches=pending.filter(p=>p.input && p.call===e.call);
          if(matches.length===1) pending.splice(pending.indexOf(matches[0]),1);
        }
        if(e.call) calls.delete(e.call);
        else if(e.source==='gemini') {
          const call=[...calls].find(([key,name])=>typeof key==='symbol' && name===e.tool);
          if(call) calls.delete(call[0]);
        }
        failure=k==='PostToolUseFailure'?e:null;
      }
      if(k==='ElicitationResult') settle(e,true);
      // Only a result matched to an outstanding request explains a retraction.
      if(pending.length<awaiting) settled=true;
      const stopped=k==='StopFailure'||k==='LimitReached';
      if(stopped) failure=e;
      if(finished.includes(k) || stopped) {
        pending.length=0;
        compacting=false;
        end=true;
        if(k==='SessionEnd') children.clear();
      }
      // SessionEnd is cleanup. It must not reset the unread clock after Stop.
      if(end && !children.size && !compacting && !completedAt && k!=='SessionEnd') completedAt=e.ts;
      last=e;
      history.push(e);
    }
    const result=(state,reason,ts=last?.ts)=>({state,reason,ts,history:history.slice(-6),
      ...(settled && !pending.length && state==='busy' ? {settled:true} : {}),
      ...(progress ? {progress} : {})});
    if(!last) return result('unknown','缺少可识别的轮次事件');
    if(last.ts>now+30000 || pending.some(p=>p.ts>now+30000 || p.prompt>now+30000))
      return result('unknown','事件时间晚于本机时间，请检查时钟');
    const open=pending.filter(p=>now-p.ts<day);
    const explicit=open.filter(p=>p.prompt && !p.uncertain && now-p.prompt<=maxAge);
    if(open.length) {
      const active=explicit.length?explicit:open;
      const prompt=explicit[0]?.kind;
      const uncertain=open.some(p=>p.uncertain);
      const expired=open.some(p=>p.prompt);
      const reason=explicit.length ? (prompt==='ReviewPrompt'?'请回到会话审阅文档':prompt==='BrowserPrompt'?'请回到浏览器完成交互':
        explicit[0].input?'有交互提示，等待你回应':'已出现授权提示，请回到会话确认') :
        uncertain?'并行或同名调用，暂时无法确认哪一项已处理':
        expired?'提示已超过两分钟，尚未看到明确结果':'曾发起授权请求，可能已由系统处理';
      return {...result(explicit.length?'wait':'verify',reason,Math.min(...active.map(p=>p.ts))),
        ...(!explicit.length ? {verification:uncertain?'ambiguous':expired?'expired':'request'} : {}),
        prompt,requests:active.map(p=>p.id),pending:open.map(p=>p.id)};
    }
    if(interrupted) return result('interrupted',children.size ?
      '主任务已中断，仍有 '+children.size+' 个子任务未收到结束信号' :
      '本轮已中断，请回到原会话检查进度后再决定是否继续',interrupted.ts);
    if(failure) return {...result('failed',labels[failure.kind]+'，请查看原窗口',failure.ts),
      requests:[JSON.stringify([turn,failure.kind,failure.ts,failure.call])]};
    if(end && !children.size && !compacting) {
      const done=result('done','本轮已结束，结果请回原窗口查看',completedAt || last.ts);
      if(!completedAt) done.closedOnly=true;
      return done;
    }
    if(now-last.ts>maxAge) return result('unknown','超过 2 分钟没有确认状态的新证据');
    if(last.kind==='SessionStart' || (last.source==='pi' && last.kind==='ElicitationResult' && !piTurn))
      return result('unknown','会话已打开，等待任务信号');
    if(compacting) return result('busy','正在压缩上下文');
    if(children.size) return result('busy','仍有 '+children.size+' 个子任务未结束');
    if(last.kind==='SubagentStop' && !started) return result('unknown','子任务已结束，主任务状态未知');
    return result('busy',labels[last.kind]+'，尚未收到结束信号');
  }

  // Reference rule for the comparison: base the state on the last signal alone.
  function baseline(events) {
    const k = events.at(-1)?.kind;
    if (!k) return 'unknown';
    if (k === 'PermissionRequest') return 'verify';
    if (k === 'PermissionPrompt' || k === 'InputPrompt') return 'wait';
    if (k === 'PostToolUseFailure' || k === 'StopFailure') return 'failed';
    if (interruptions.includes(k)) return 'interrupted';
    return finished.includes(k) || k === 'SubagentStop' ? 'done' : 'busy';
  }
  // Snapshot delivery. Dismissal and snooze belong to requests, not to a session's next turn.
  // Only fixed text can reach the UI. A notification API returning successfully
  // says nothing about delivery, Focus settings or whether the user saw it.
  const notices={
    initial:'首次读取时已存在，保留待办，不重复提醒',
    inbox:'已加入待处理，同一请求只提醒一次',
    island:'已展开灵动岛，同一请求不重复展开',
    viewing:'当时正在查看面板，未打断操作',
    settings:'当时正在设置，未自动展开灵动岛',
    islandOff:'当时未开启灵动岛提醒，仅列入待处理',
    systemOff:'当时未开启系统通知，仅列入待处理',
    system:'已请求系统通知，无法确认是否送达',
    systemError:'系统通知调用失败，请检查通知权限',
    page:'已在页内提醒，当时未开启桌面提醒',
    browser:'已请求浏览器通知，无法确认是否送达',
    unavailable:'桌面提醒不可用，已保留页内提醒'
  };

  class Inbox {
    seen=new Map();
    fresh=new Map();
    sequence=0;
    reminders=new Set();
    unread=new Map();
    muted=new Map();
    initialized=false;
    keys(row) { return (row.pending||row.requests||[]).map(id=>JSON.stringify([row.id,id])); }
    mute(row,now,snooze=false) {
      for(const key of this.keys(row)) {
        this.muted.set(key,{until:snooze?now+60000:Infinity,expires:now+day});
        this.reminders.delete(key);
      }
      this.unread.delete(row.id);
    }
    restore(row) {
      for(const key of this.keys(row)) this.muted.delete(key);
    }
    hasReminder(row) {
      return this.keys(row).some(key=>this.reminders.has(key));
    }
    status(row,now) {
      const keys=this.keys(row);
      if(!keys.length || !keys.every(k=>this.muted.get(k)?.until>now)) return '';
      return keys.some(k=>this.muted.get(k).until!==Infinity)?'已稍后提醒':'本次已忽略';
    }
    // One ticket per session per refresh, shared only by the new requests.
    // A late browser error can correct that ticket, never a subsequent prompt.
    record(id,outcome) {
      const ticket=this.fresh.get(id);
      const amend=value=>{
        if(ticket && Object.hasOwn(notices,value)) ticket.outcome=value;
      };
      amend(outcome);
      return amend;
    }
    explain(row,now,mode='live') {
      if(mode==='snapshot') return '文件快照只展示状态，不发送提醒';
      if(mode==='log') return '只读日志仅显示进度，不发送交互提醒';
      if(mode==='readOnly') return '只读模式暂停交互提醒 · ⋯ → 返回本地信号';
      if(row.source==='gemini-app') return '仅能检测生成状态，无法识别交互提示';
      const muted=this.status(row,now);
      if(muted) return muted==='已稍后提醒'?'已稍后提醒，到时仍待处理才会再提醒':'本次已忽略，不会更改授权状态';
      if(row.state==='verify' && !this.hasReminder(row)) {
        if(row.verification==='expired') return '提示已超过 2 分钟，保留记录，不再弹窗';
        if(row.verification==='ambiguous') return '无法匹配并发请求，请回到会话核实';
        return '仅收到授权请求，尚无明确的人工交互提示';
      }
      if(row.state==='wait' || this.hasReminder(row)) {
        if(mode==='demo') return '模拟交互提示，仅在演示中显示';
        let latest, repeat=false;
        for(const id of row.requests || []) {
          const key=JSON.stringify([row.id,id]);
          const ticket=this.seen.get(key);
          if(!ticket || this.muted.get(key)?.until>now || ticket.until<now) continue;
          if(row.state!=='wait' && !this.reminders.has(key)) continue;
          if(!latest || ticket.order>latest.order) {
            latest=ticket;
            repeat=this.reminders.has(key);
          } else if(ticket===latest && !this.reminders.has(key)) repeat=false;
        }
        if(latest) return (repeat?'稍后提醒到期 · ':'')+notices[latest.outcome];
        if(row.requests?.length && row.requests.every(id=>
          this.muted.get(JSON.stringify([row.id,id]))?.until>now)) return '明确提示已静音，其他请求待核实';
        return '未记录到本次提醒';
      }
      if(row.state==='failed') return '执行异常仅在列表标记，默认不弹窗';
      if(row.settled) return '已收到请求对应的结果，无需继续提醒';
      if(row.state==='done'||row.state==='interrupted') return '本轮已结束，无待处理的交互';
      if(row.state==='unknown') return '缺少可靠信号，暂不提醒';
      return '尚未收到需要你回应的提示';
    }
    update(list,now) {
      this.fresh.clear();
      for(const [k,ticket] of this.seen) if(ticket.until<now) this.seen.delete(k);
      for(const [k,m] of this.muted) if(m.expires<=now) this.muted.delete(k);
      const active=new Set(), added=new Set();
      for(const row of list) {
        if(!attention.includes(row.state)) continue;
        for(const id of row.requests) {
          const key=JSON.stringify([row.id,id]);
          const muted=this.muted.get(key);
          if(muted?.until>now) continue;
          if(muted) this.muted.delete(key);
          if(muted) this.reminders.add(key);
          if(!this.reminders.has(key) && row.state!=='wait') continue;
          active.add(key);
          if(!muted && this.seen.has(key)) continue;
          let ticket=this.fresh.get(row.id);
          if(!ticket) {
            ticket={order:++this.sequence,until:now+day,outcome:this.initialized?'inbox':'initial'};
            this.fresh.set(row.id,ticket);
          }
          this.seen.set(key,ticket);
          if(!this.initialized) continue;
          if(!this.unread.has(row.id)) this.unread.set(row.id,new Set());
          this.unread.get(row.id).add(key);
          added.add(row.id);
        }
      }
      for(const key of this.reminders) if(!active.has(key)) this.reminders.delete(key);
      for(const [id,keys] of this.unread) {
        for(const key of keys) if(!active.has(key)) keys.delete(key);
        if(!keys.size) this.unread.delete(id);
      }
      this.initialized=true;
      return [...added];
    }
  }
  return {parse,classify,baseline,labels,hooks,providers,sourceName,adapterId,prompts,maxAge,validLabel,Inbox,day,attention,priority,compare,
    codexChild,childHeader,isActive,windows,listPreferences,SessionList};
})();
if (typeof module !== 'undefined') module.exports = AgentBell;
