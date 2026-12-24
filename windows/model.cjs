'use strict';

// Project only display data out of the process that reads local files.
// Neither raw events nor destinations belong in the renderer.
const engine = require('../engine.js');
const menu = require('../menu-model.js');
const ui = require('../native-i18n.js');
const {hash} = require('../adapters.cjs');
const {t} = ui;

function preferences(value, locale) {
  return {
    lang: ui.select(value?.lang, locale),
    live: value?.live === true,
    alerts: value?.alerts !== false,
    titles: value?.titles !== false,
    idle: engine.listPreferences(value).idle
  };
}

function sample(resolved) {
  const example = menu.example(0, t);
  const [wait, verify, failure, work, result] = example.sessions;
  failure.source = 'claude';
  work.source = 'codex';
  work.events = [{kind:'task_started',ts:menu.demoTime-38000},{kind:'item_completed',ts:menu.demoTime-11000}];
  result.source = 'claude';
  if (resolved) wait.events.push({kind:'PostToolUse',tool:'build',ts:menu.demoTime-1500});
  return {sessions:[wait,verify,work,result,failure]};
}

const validLink = value => typeof value === 'string' &&
  /^codex:\/\/threads\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value) &&
  value.length === 52;

function position(area, anchor) {
  const width = Math.min(428, area.width - 16), height = Math.min(588, area.height - 16);
  const clamp = (value,min,max) => Math.max(min,Math.min(max,Math.round(value)));
  return {width,height,
    x:clamp(anchor.x-width/2,area.x+8,area.x+area.width-width-8),
    y:anchor.y < area.y + area.height/2 ? area.y+8 : area.y+area.height-height-8};
}

// Overlay a small running count on the original cat. The top-right dot
// remains independent. At 10+ the tooltip keeps the exact count.
function badgeBitmap(base, running, waiting) {
  if (base.length !== 32*32*4) throw Error('Expected a 32px tray image');
  const pixels = Buffer.from(base);
  const set = (x,y,color) => pixels.writeUInt32LE(color,4*(32*y+x));
  const circle = (x,y,r,color) => {
    for(let j=0;j<32;j++) for(let i=0;i<32;i++)
      if((i-x)**2+(j-y)**2<=r*r) set(i,j,color);
  };
  if (waiting) {
    circle(26,5,5.5,0xff30251b);
    circle(26,5,4,0xffff902e);
  }
  const digits = ['75557','26227','71747','71717','55711','74717','74757','71111','75757','75717','02720'];
  const rows = digits[Math.min(10,running)];
  circle(24,24,8.5,0xff171921);
  circle(24,24,7.3,running ? 0xff86efc6 : 0xffe6e8ec);
  for(let y=0;y<10;y++) for(let x=0;x<6;x++)
    if (Number(rows[y>>1]) & (4>>(x>>1))) set(21+x,19+y,0xff13151a);
  return pixels;
}

function createModel({reader, hooks, saved, locale, canOpen=()=>false, alert=()=>false, clock=Date.now}) {
  const prefs = preferences(saved,locale);
  const liveList = new engine.SessionList(saved?.marks,clock());
  let demoList = new engine.SessionList();
  let inbox = new engine.Inbox(), current = new Map(), resolved = false;
  let epoch = 0;
  const settings = () => ({...prefs,marks:liveList.records(clock())});
  function reset() {
    resolved = false;
    demoList = new engine.SessionList();
    inbox = new engine.Inbox();
    epoch++;
    current.clear();
  }
  function change(key,value) {
    if (key==='lang' && ['en','zh'].includes(value)) prefs.lang = value;
    else if (key==='idle' && engine.windows.idle.includes(value)) prefs.idle=value;
    else if (['live','alerts','titles'].includes(key) && typeof value==='boolean') {
      if (key==='live' && value!==prefs.live) reset();
      prefs[key]=value;
    } else return false;
    return true;
  }
  function refresh() {
    ui.use(prefs.lang);
    const instant=clock(), now=prefs.live ? instant : menu.demoTime;
    let routes=new Map(), feed, partial=false;
    const fromLogs=new Set();
    if (prefs.live) {
      let logs={sessions:[]}, signals={sessions:[]};
      try { logs=reader.scan({now,titles:prefs.titles}); } catch { partial=true; }
      try { signals=hooks.scan({now}); } catch { partial=true; }
      partial=partial || Boolean(logs.note || signals.note);
      routes=logs.routes || routes;
      for(const log of logs.sessions) fromLogs.add(log.id);
      feed=menu.withPeers(logs,signals,true);
    } else feed=sample(resolved);
    const list=prefs.live ? liveList : demoList;
    const view=menu.snapshot(feed,now,inbox,instant,{prefs,list,translate:t});
    const added = prefs.live ? view.added : [];
    if (added.length) {
      let outcome='systemOff';
      if (prefs.alerts) {
        outcome='systemError';
        try { if (alert(prefs.lang)) outcome='system'; } catch {}
      }
      for(const id of added) inbox.record(id,outcome);
    }
    const focus=prefs.live && routes.size>0 && canOpen();
    current=new Map();
    const rows=view.all.map(row=>{
      const {id,state,ts,source}=row;
      const short=id.split(':').pop().slice(0,8);
      const name = prefs.live ? (prefs.titles && row.name && fromLogs.has(id) ?
        menu.cleanTitle(row.name) : t('会话')+' · '+short) : row.name;
      const binding=focus && source==='codex' && row.history.at(-1)?.kind!=='SessionEnd' && routes.get(id);
      const key=hash(JSON.stringify([epoch,id,state,ts,row.pending,binding]));
      current.set(key,{row,binding});
      return {key,identity:hash(id),name,source,short:prefs.live ? short : '',state,
        label:t(menu.names[state]),age:ui.duration(menu.age(ts,now)),
        reason:t(row.reason),notice:t(inbox.explain(row,instant,prefs.live?'live':'demo')),
        active:engine.isActive(row,now),pending:!row.muted && (state==='wait' || row.reminder),
        muted:!!row.muted,closable:!!row.closable && !row.reminder && !row.muted,
        resume:!!binding,resolve:!prefs.live && id==='0' && !resolved,
        history:row.history.map(e=>({label:t(engine.labels[e.kind]),age:ui.duration(menu.age(e.ts,now))}))};
    });
    return {rows,partial,prefs:{...prefs},waiting:view.waiting,running:view.counts.busy,
      added:added.length,resolved};
  }
  function action(type,key) {
    const entry=current.get(key);
    if (!entry) return false;
    const {row,binding}=entry;
    if (type==='resume' && prefs.live && binding && canOpen()) {
      const target=reader.resolve(row.id,binding,{now:clock()});
      return validLink(target) ? target : false;
    }
    if (type==='resolve' && !prefs.live && row.id==='0' && !resolved) resolved=true;
    else if (type==='archive') return (prefs.live?liveList:demoList).mark(row);
    else if (type==='restore' && row.muted) inbox.restore(row);
    else if (['snooze','dismiss'].includes(type) && !row.muted && (row.state==='wait'||row.reminder))
      inbox.mute(row,clock(),type==='snooze');
    else return false;
    return true;
  }
  return {refresh,settings,change,action,reset};
}

module.exports={createModel,validLink,position,badgeBitmap,preferences};
