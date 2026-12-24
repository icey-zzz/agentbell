'use strict';
// Shared by the macOS script host and Node's test runner.
const BellMenu = ((engine, examples) => {
  const names = {wait:'等待处理',verify:'待核实',failed:'执行异常',busy:'执行中',interrupted:'已中断',done:'本轮结束',unknown:'状态未知'};
  const order = engine.priority;
  const symbols = {wait:'bell.badge.fill',verify:'clock.badge.questionmark',failed:'exclamationmark.triangle',busy:'play.circle',interrupted:'stop.circle',done:'checkmark.circle',unknown:'questionmark.circle'};
  const day = 24 * 60 * 60 * 1000;
  const maxRows = 12;

  function age(ts, now) {
    const s = Math.floor((now-ts)/1000);
    if (!Number.isFinite(s) || s < -30) return '时间未知';
    if (s < 5) return '刚刚';
    if (s < 60) return s+' 秒前';
    return s < 3600 ? Math.floor(s/60)+' 分钟前' : Math.floor(s/3600)+' 小时前';
  }

  function decode(text, truncated = false, logName = '') {
    if(logName && engine.childHeader(text)) return {sessions:[],note:'',child:true};
    const {groups, skipped, partial} = engine.parse(text);
    // The dedicated feed accepts only hook events. Explicitly chosen logs accept only rollouts.
    const sessions = [];
    for (const [id,events] of groups) {
      if (logName) {
        if (id === 'rollout') sessions.push({id:logName, source:'codex', name:logName, events});
        continue;
      }
      if (id === 'rollout' || events.some(e=>e.child)) continue;
      const label = events.at(-1).label || '会话';
      sessions.push({id, source:events[0].source, name:label+' · '+id.split(':').pop().slice(0,8), events});
    }
    const notes=[];
    if (truncated) notes.push('仅读取了末尾 2 MiB');
    if (skipped || partial) notes.push('已跳过不完整记录');
    if (!sessions.length) notes.push(logName?'未识别到轮次事件':'没有识别到 Hook 信号');
    return {sessions, note:notes.join(' · ')};
  }

  // Keep the turn boundary even when large tool outputs push it out of the tail.
  // Only normalized progress metadata survives each refresh.
  function followTurn(previous, text, name, truncated) {
    const feed=decode(text,false,name);
    if(feed.child) return feed;
    const events=previous.concat(feed.sessions[0]?.events || []);
    let start=events.length-1;
    while(start>=0 && events[start].kind!=='task_started') start--;
    const turn=events.slice(Math.max(0,start));
    if(!turn.length) return {sessions:[],note:feed.note};
    const note=truncated && start<0 ? '可能缺少本轮开始信号' : '';
    return {sessions:[{id:name,source:'codex',name,events:turn}],note};
  }

  // Only look up metadata for a rollout in this Codex home's dated sessions tree.
  // Neither the displayed suffix nor the list position is a thread identifier.
  function logThread(file,home) {
    const filename=file.split('/').pop();
    const match=/^rollout-(\d{4})-(\d{2})-(\d{2})T\d{2}-\d{2}-\d{2}-([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\.jsonl$/i.exec(filename);
    if(!match || !home) return '';
    const expected=home.replace(/\/+$/,'')+'/sessions/'+match.slice(1,4).join('/')+'/'+filename;
    return file===expected ? match[4] : '';
  }

  function cleanTitle(value) {
    if(typeof value!=='string') return '';
    const title=value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ')
      .replace(/\s+/g,' ').trim();
    return Array.from(title).slice(0,64).join('');
  }

  function threadTitles(text,ids) {
    const result=new Map();
    for(const line of text.split('\n')) {
      let row;
      try { row=JSON.parse(line); } catch { continue; }
      if(!row || !ids.has(row.id) || typeof row.thread_name!=='string') continue;
      // The index appends renames. A later empty name clears the earlier label.
      const title=cleanTitle(row.thread_name);
      if(title) result.set(row.id,title);
      else result.delete(row.id);
    }
    return result;
  }

  // Decorate only a fresh snapshot. The reader, inbox and click tokens keep their original IDs.
  function nameLogs(rows,logIds,titles,aliases) {
    for(const row of rows) {
      const id=logIds.get(row.id);
      const name=aliases.get(row.id) || (id && titles.get(id));
      if(!name) continue;
      row.name=name;
      row.short=id ? id.slice(-8) : row.id;
    }
  }

  // The progress reader's ID may be a display label, never a focus key.
  function bindRoute(row,targets,key) {
    const target=key && targets[key];
    row.route=row.history.at(-1)?.kind==='SessionEnd' ? '' : target?.type||'';
    row.routeKey=row.route ? key : '';
    row.binding=row.route ? target.binding||'' : '';
  }

  // SessionEnd removes the private locator. Keep only a title already shown
  // in this view, never a terminal handle, ID for navigation or raw path.
  function nameHooks(rows,targets,aliases,show,seen=new Map(),t=s=>s) {
    const visible=new Set(rows.map(r=>r.id));
    for(const key of seen.keys()) if(!show || !visible.has(key)) seen.delete(key);
    for(const row of rows) {
      const target=targets[row.id];
      bindRoute(row,targets,row.id);
      delete row.short;
      const short=row.id.split(':').pop().slice(0,8);
      if(!show) {
        row.name=t('会话')+' · '+short;
        continue;
      }
      const title=cleanTitle(target?.title);
      const ended=row.history.at(-1)?.kind==='SessionEnd';
      if(title) seen.set(row.id,target.summary?{summary:title}:title);
      else if(!ended) seen.delete(row.id);
      const cached=seen.get(row.id);
      const name=aliases.get(row.id) || (cached?.summary?t('摘要')+' · '+cached.summary:cached) || target?.label;
      if(name) {
        row.name=name;
        row.short=short;
      } else if(!row.history.at(-1)?.label && row.name==='会话 · '+short) row.name=t('会话')+' · '+short;
    }
  }

  // Manually selected logs keep their original scope. Recent sessions can
  // have two sources. Keep both streams separate, without mutating a reader.
  function withPeers(logs,signals,recent=false) {
    const sessions=logs.sessions.slice();
    const index=new Map(sessions.map((log,i)=>[log.id,i]));
    for(const s of signals.sessions) {
      if(s.source==='codex' && (!recent || logs.hidden?.has(s.id))) continue;
      const i=index.get(s.id);
      if(i===undefined || s.source!=='codex') sessions.push(s);
      else sessions[i]={...sessions[i],hooks:s.events};
    }
    return {sessions,note:[logs.note,signals.note].filter(Boolean).join(' · ')};
  }

  // A progress marker cannot settle an approval, and a late Stop from
  // another turn must not close the current task.
  function reconcile(log,events,hooks,now) {
    const hook=engine.classify(hooks,now);
    if(!hook.ts || hook.ts>now+30000 || now-hook.ts>=day) return log;
    if(!log.ts || log.ts>now+30000 || now-log.ts>=day) return hook;
    const ended=log.state==='done' || log.state==='interrupted';
    const start=log.progress?.start;
    const request=hook.state==='verify';
    const terminal=hook.state==='done' || hook.state==='interrupted';
    const openRequest=request && start && hook.ts>=start && !ended;
    const trailingUsage=terminal && start && hook.ts>start && !ended &&
      log.history.at(-1)?.kind==='token_count' && !(log.progress.activity>hook.ts);
    if(hook.ts<=log.ts && !openRequest && !trailingUsage) return log;
    const submit=hooks.findLast(e=>e.kind==='UserPromptSubmit');
    if(submit && submit.ts>log.ts && submit.ts<=hook.ts) return hook;
    const raw=events.find(e=>e.turn)?.turn;
    const turn=hook.history.findLast(e=>e.turn && (!submit || e.ts>=submit.ts))?.turn || submit?.turn;
    if(raw && turn) {
      const key=typeof module==='undefined' ? turnKey(raw) : require('./adapters.cjs').hash(raw);
      if(key!==turn) return ended && request && !submit ? hook : log;
    } else if(start && submit && submit.ts<start && !request) {
      return log;
    }
    if(ended) return request ? hook : log;
    if(start) {
      hook.progress={...log.progress};
      if(terminal) hook.progress.end=hook.ts;
    }
    return hook;
  }

  function combineLogs(feeds) {
    const sessions = feeds.flatMap(f=>f.sessions);
    const warnings = feeds.filter(f=>f.note).length;
    return {sessions,note:'普通日志仅显示进度'+(warnings?' · '+warnings+' 个文件读取受限':'')};
  }

  // Freeze simulated time so the scenarios remain repeatable with the menu open.
  const demoTime = 1_800_000_000_000;
  const demoButtons = ['模拟新授权请求','模拟工具返回','模拟任务结束','重置演示'];
  function example(step,t=s=>s) {
    const sessions=examples.demo().map(s=>({...s,name:t(s.name)+' · '+s.short}));
    if (step>0) {
      const kinds = ['UserPromptSubmit','PermissionPrompt','PostToolUse','Stop'];
      const events=kinds.slice(0,step+1).map((kind,i)=>({kind,ts:demoTime-(step-i)*1000,tool:'check'}));
      sessions.push({id:'check',source:'claude',name:t('发布前检查'),events});
    }
    return {sessions,note:''};
  }

  // The running count follows the cat when the notch strip is hidden.
  // Keep the attention count separate so a prompt never looks like work in progress.
  function badge(view,islandMode,demo=false,t=s=>s) {
    const value=islandMode ? view.title : String(view.counts.busy);
    const label=islandMode ? t('需关注')+' '+(value||'0') : t('执行中')+' '+value;
    return {text:demo ? (t('演示')+' '+value).trim() : value,
      label:label+(view.waiting?' · '+t('等你回应')+' '+view.waiting:'')};
  }

  function snapshot(feed, now, inbox, reminderTime=now, options={}) {
    const rows=[];
    const prefs=engine.listPreferences(options.prefs);
    let hasSignals=false;
    let inspected;
    for (const {id,name,events,source,hooks} of feed.sessions) {
      const log=engine.classify(events,now);
      const x=hooks ? reconcile(log,events,hooks,now) : log;
      // Avoid filling the menu with long-finished sessions. Keep every active one.
      if (!x.ts || now-x.ts>=day) continue;
      hasSignals=true;
      const row={id,name,source,sourceName:engine.sourceName(source||'codex',events.at(-1)),...x};
      // Selected logs are explicit inspections. In aggregate views filter
      // before the inbox, badges, menus, pagination and recap see the rows.
      if(options.list && !(options.selected && source==='codex') && !options.list.include(row,now,prefs)) {
        if(id===options.detail && row.unread) inspected={...row,unread:false,closable:false};
        continue;
      }
      rows.push(row);
    }
    rows.sort(engine.compare);
    const counts=Object.fromEntries(order.map(state=>[state,0]));
    for (const row of rows) counts[row.state]++;
    const added=inbox.update(rows,reminderTime);
    let waiting=0;
    for(const r of rows) {
      r.muted=inbox.status(r,reminderTime);
      r.reminder=inbox.hasReminder(r);
      // A new, unconfirmed request must not unmute a different prompt.
      // In a waiting row, requests contains only explicit prompts, pending contains both.
      if(r.state==='wait' && !inbox.status({id:r.id,requests:r.requests},reminderTime)) waiting++;
    }
    const active=rows.filter(r=>engine.isActive(r,now));
    const needs=active.filter(r=>engine.attention.includes(r.state));
    const state=needs[0]?.state || rows.find(r=>!r.muted)?.state;
    const t=options.translate || (s=>s);
    const summary=rows.length ? order.filter(k=>counts[k]).map(k=>counts[k]+' '+t(names[k])).join('   ') :
      t(hasSignals?'暂时没有新任务':'近 24 小时暂无信号');
    return {all:rows,active,inspected,hasSignals,rows:rows.slice(0,maxRows),hidden:Math.max(0,rows.length-maxRows),added,counts,waiting,
      title:needs.length ? String(needs.length) : '',
      symbol:symbols[state] || 'bell',summary,note:feed.note || ''};
  }
  return {names,symbols,age,decode,followTurn,logThread,cleanTitle,threadTitles,nameLogs,nameHooks,bindRoute,withPeers,combineLogs,badge,snapshot,example,demoTime,demoButtons};
})(typeof module==='undefined' ? AgentBell : require('./engine.js'),
   typeof module==='undefined' ? scenarios : require('./cases.js'));
if (typeof module!=='undefined') module.exports=BellMenu;
