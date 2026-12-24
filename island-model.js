'use strict';
// Platform independent. Read-only completion cards are opt-in, never permission requests.
const BellIsland = ((engine) => {
  const pending = r => !r.muted && (r.state==='wait' || !!r.reminder);
  // Explicitly selected logs stay visible even when their turn has ended.
  const defaultTab = view => view.readOnly && !view.recent ? 'all' : 'active';
  // A short fingerprint is for display only. Missing evidence never means a match.
  function versionInfo(running,local,now=Date.now()) {
    const time=clock(now);
    const valid=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s);
    const short=s=>valid(s)?s.slice(0,12):'未知';
    const hint='面板脚本 · 运行中 '+short(running)+' · 本地 '+short(local);
    if(!valid(running) || !valid(local))
      return {state:'unknown',text:'无法核对版本，请检查本地文件',hint,time};
    if(running!==local)
      return {state:'changed',text:'本地已变更，退出再打开即可生效',hint,time};
    return {state:'same',text:'运行版本与本地一致',hint,time};
  }
  // A stale button must never affect a newer request in the same session.
  const token = row => JSON.stringify([row.id,row.state,row.ts,row.muted,row.pending||row.requests,row.route,row.reminder,row.routeKey,row.binding]);
  // A live turn can advance while the pointer is down. Never upgrade a
  // progress-only click to a jump or follow a replacement target.
  function accepts(row,latest,action,readOnly) {
    if(!latest || row.id!==latest.id) return false;
    if(row.token===token(latest)) return true;
    if(!readOnly || row.unread || latest.unread) return false;
    if(action==='progress') return true;
    return action==='visit' && row.route===latest.route && row.binding===latest.binding &&
      row.routeKey===latest.routeKey;
  }
  const safeName = (row,demo,all,t=s=>s) => demo ? row.name.split(' · ')[0] :
    all ? row.name : t('会话')+' · '+row.id.split(':').pop().slice(0,8);
  function elapsed(ts,now) {
    const seconds=Math.max(0,Math.floor((now-ts)/1000));
    if(seconds<60) return seconds+' 秒';
    if(seconds<3600) return Math.floor(seconds/60)+' 分 '+String(seconds%60).padStart(2,'0')+' 秒';
    return Math.floor(seconds/3600)+' 时 '+Math.floor(seconds%3600/60)+' 分';
  }
  function clock(ts) {
    const d=new Date(ts);
    return [d.getHours(),d.getMinutes(),d.getSeconds()].map(n=>String(n).padStart(2,'0')).join(':');
  }
  // Rollouts only. Display clock times, never raw IDs or event payloads.
  function progressLines(row,now) {
    const p=row.progress;
    const lines=[];
    const add=(name,ts)=>lines.push({name,time:clock(ts)});
    if(p?.start && p.start<=(p.end||now)) {
      add('本轮开始',p.start);
      const seen=p.activity||p.usage;
      if(seen>=p.start && seen<=(p.end||now)) add(p.activity?'最近进度':'最近用量更新',seen);
      if(p.end) add(row.state==='interrupted'?'本轮中断':'本轮结束',p.end);
    }
    if(!lines.length && row.ts && row.ts<=now) add('最后信号',row.ts);
    return lines;
  }
  // A notch divides the menu bar into two usable regions. Never put controls behind the camera.
  function geometry(frame, topInset, left, right, running=0) {
    const top=frame.origin.y+frame.size.height;
    const a=left && left.origin.x+left.size.width, b=right?.origin.x;
    const cutout=topInset>0 && b>a && a>frame.origin.x && b<frame.origin.x+frame.size.width;
    const center=cutout?(a+b)/2:frame.origin.x+frame.size.width/2;
    const gap=cutout?Math.ceil(b)-Math.floor(a):0;
    const band=cutout?Math.max(30,Math.ceil(topInset)+1):26;
    // Pin the cat at the left edge of the camera. Only the number needs
    // extra space as the session count grows.
    const catWidth=20, countWidth=20+8*(String(running).length-1);
    const compact=catWidth+gap+countWidth;
    const compactX=cutout?Math.floor(a)-catWidth:Math.round(center-compact/2);
    return {top,center,gap,band,catWidth,countWidth,compact,compactX,expanded:Math.max(492,gap+264)};
  }

  // Position the same expanded panel below the status item, clear of the
  // menu bar and the Dock. AppKit may still be positioning a new status item.
  function menuGeometry(visible,anchor) {
    const left=visible.origin.x, right=left+visible.size.width;
    const top=visible.origin.y+visible.size.height;
    const width=492, margin=8;
    const mid=anchor.origin.x+anchor.size.width/2;
    const valid=mid>=left && mid<=right && Math.abs(anchor.origin.y-top)<64;
    const x=Math.max(left+margin,Math.min(Math.round(mid-width/2),right-margin-width));
    return {x:valid?x:right-margin-width,top:(valid?Math.min(top,anchor.origin.y):top)-5,
      band:38,expanded:width};
  }

  const delays=[3,7,15,0];
  function preferences(values={}) {
    return {...engine.listPreferences(values),hover:values?.hover!==false,motion:values?.motion!==false,
      delay:delays.includes(values?.delay)?values.delay:7,finish:values?.finish===true,
      island:values?.island!==false,alerts:values?.alerts!==false,titles:values?.titles!==false};
  }

  // Time away means time since the last manual panel visit. Never observe
  // global input, foreground apps or the contents of another window.
  function recap(rows,since,until) {
    if(!since || until-since<60000) return '';
    const totals={wait:0,verify:0,done:0,failed:0,busy:0};
    for(const row of rows) {
      if(row.muted || !Object.hasOwn(totals,row.state)) continue;
      if((row.state==='done'||row.state==='failed') && (!row.unread || row.ts<=since || row.ts>until)) continue;
      totals[row.state]++;
    }
    const parts=[];
    for(const [key,label] of [['wait','待回应'],['verify','待核实'],['done','新完成'],['failed','新异常'],['busy','执行中']]) {
      if(totals[key]) parts.push(totals[key]+' '+label);
    }
    const minutes=Math.floor((until-since)/60000);
    const age=minutes<60?minutes+' 分钟':minutes<1440?Math.floor(minutes/60)+' 小时':'24 小时以上';
    return parts.length?'离开 '+age+'   ·   '+parts.join('   '):'';
  }

  class State {
    constructor(values) { this.prefs=preferences(values); this.reset(); }
    reset() {
      this.settings=false;
      this.running=new Set();
      this.open=false;
      this.tab=this.home='active';
      this.page=0;
      this.detail='';
      this.due=0;
      this.inside=false;
      this.ready=false;
      this.focusId='';
      this.away=null;
    }
    configure() {
      this.open=true;
      this.settings=true;
      this.due=0;
    }
    expand(tab,now,automatic=false) {
      this.automatic=automatic;
      this.settings=false;
      this.open=true;
      this.tab=tab;
      this.focusId='';
      this.page=0;
      this.detail='';
      this.interact(now);
    }
    interact(now) {
      this.due=!this.open || this.settings || this.inside || !this.prefs.delay ? 0 : now+this.prefs.delay*1000;
    }
    collapse() {
      this.settings=false;
      this.open=false;
      this.detail='';
      this.page=0;
      this.due=0;
    }
    hover(inside,now) {
      this.inside=inside;
      if(this.settings) return;
      if(this.open) this.due=inside || !this.prefs.delay ? 0 : now+700;
      else this.due=inside && this.prefs.hover ? now+220 : 0;
    }
    tick(now) {
      if(!this.due || now<this.due) return;
      this.due=0;
      if(this.open) this.collapse();
      else if(this.inside) this.expand(this.home,now);
    }
    update(view,allow,now) {
      const before=this.ready;
      this.home=defaultTab(view);
      this.ready=view.all.some(pending);
      // Keep the inspected session in place even if it just left Active.
      if(this.detail && view.inspected?.id!==this.detail &&
         !view.all.some(r=>r.id===this.detail && (this.tab!=='todo'||pending(r)))) this.detail='';
      const finished=view.readOnly && this.prefs.finish && view.all.find(r=>
        this.running.has(r.id) && r.state==='done' && r.history.at(-1)?.kind==='task_complete');
      this.running=new Set(view.readOnly ? view.all.filter(r=>r.state==='busy').map(r=>r.id) : []);
      if(this.settings) return false;
      if(finished && !this.open) {
        this.expand('all',now,true);
        this.focusId=finished.id;
        return true;
      }
      if(!this.ready && before && this.tab==='todo' && !this.detail) this.collapse();
      if(!allow || !view.added.length) return false;
      const added=new Set(view.added);
      const fresh=view.all.find(r=>pending(r) && added.has(r.id));
      if(!fresh) return false;
      // Never replace a list underneath the user's pointer.
      if(this.open && this.inside) return false;
      this.expand('todo',now,true);
      this.focusId=fresh.id;
      return true;
    }
    layout(view,demo,now,maxHeight,islandMode=this.prefs.island,t=s=>s) {
      const todo=view.all.filter(pending);
      if(this.settings) {
        const rows=(demo?2:3)+(islandMode?3:0)+4;
        return {open:true,settings:true,demo,count:todo.length,height:113+43*rows};
      }
      if(!this.open) return {open:false,count:todo.length,running:view.all.filter(r=>r.state==='busy').length};
      const compact=this.tab!=='todo';
      const detail=this.detail && (view.all.find(r=>r.id===this.detail) ||
        (view.inspected?.id===this.detail && view.inspected));
      const summary=this.tab==='active' && !detail && !this.automatic && this.away && maxHeight>=250 ?
        recap(view.all,this.away.since,this.away.until) : '';
      const extra=summary?34:0;
      const list=detail?[detail]:compact?view[this.tab]:todo;
      const timeline=detail && view.readOnly ? progressLines(detail,now) : [];
      const stride=detail?156+(timeline.length?12+24*timeline.length:0):compact?60:116;
      const capacity=Math.max(1,Math.min(compact?this.prefs.limit:3,Math.floor((maxHeight-112-extra)/stride)));
      const pages=Math.max(1,Math.ceil(list.length/capacity));
      if(this.focusId) {
        const i=list.findIndex(r=>r.id===this.focusId);
        if(i>=0) this.page=Math.floor(i/capacity);
        this.focusId='';
      }
      // A single detail card has only one page. Keep the list page for Back.
      if(!detail) this.page=Math.max(0,Math.min(this.page,pages-1));
      const page=detail?0:this.page;
      const reveal=!!detail || !this.automatic;
      const rows=list.slice(page*capacity,(page+1)*capacity).map(r=>({
        id:r.id,token:token(r),name:safeName(r,demo,reveal,t),source:r.source,short:reveal?r.short:undefined,
        state:r.state,sourceName:r.sourceName,prompt:r.prompt,route:r.route,routeKey:r.routeKey,binding:r.binding,muted:r.muted,age:elapsed(r.ts,now),
        unread:r.unread,closable:r.closable && !r.reminder && !r.muted,
        duration:detail && view.readOnly && r.progress && r.progress.start<=(r.progress.end||now) &&
          (r.progress.end || r.state==='busy') ?
          (r.progress.end?'用时 ':'已运行 ')+elapsed(r.progress.start,r.progress.end||now):'',
        input:r.state==='wait' && r.reason.includes('交互'),reason:r.reason,
        notice:detail?r.notice:undefined
      }));
      const footer=demo || pages>1;
      const height=54+extra+(rows.length?stride*rows.length:88)+(footer?44:5);
      return {open:this.open,tab:this.tab,detail:!!detail,demo,total:view.all.length,active:view.active.length,count:todo.length,
        summary,extra,hasSignals:view.hasSignals,
        rows,timeline,stride,page,pages,footer,height};
    }
  }
  return {State,token,accepts,pending,defaultTab,versionInfo,elapsed,safeName,geometry,menuGeometry,preferences,delays,recap};
})(typeof module==='undefined' ? AgentBell : require('./engine.js'));
if(typeof module!=='undefined') module.exports=BellIsland;
