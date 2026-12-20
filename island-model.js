'use strict';
// Platform independent. Read-only completion cards are opt-in, never permission requests.
const BellIsland = (() => {
  const pending = r => !r.muted && (r.state==='wait' || !!r.reminder);
  // Explicitly selected logs stay visible even when their turn has ended.
  const defaultTab = view => view.readOnly && !view.recent ? 'all' : 'active';
  // A stale button must never affect a newer request in the same session.
  const token = row => JSON.stringify([row.id,row.state,row.ts,row.muted,row.pending||row.requests,row.route]);
  const safeName = (row,demo,all) => demo ? row.name.split(' · ')[0] :
    all ? row.name : '会话 · '+row.id.split(':').pop().slice(0,8);
  function elapsed(ts,now) {
    const seconds=Math.max(0,Math.floor((now-ts)/1000));
    if(seconds<60) return seconds+' 秒';
    if(seconds<3600) return Math.floor(seconds/60)+' 分 '+String(seconds%60).padStart(2,'0')+' 秒';
    return Math.floor(seconds/3600)+' 时 '+Math.floor(seconds%3600/60)+' 分';
  }
  // Rollouts only. Display clock times, never raw IDs or event payloads.
  function progressLines(row,now) {
    const p=row.progress;
    const lines=[];
    const clock=ts=>{
      const d=new Date(ts);
      return [d.getHours(),d.getMinutes(),d.getSeconds()].map(n=>String(n).padStart(2,'0')).join(':');
    };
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
    return {hover:values?.hover!==false,motion:values?.motion!==false,
      delay:delays.includes(values?.delay)?values.delay:7,finish:values?.finish===true,
      island:values?.island!==false,alerts:values?.alerts!==false,titles:values?.titles!==false};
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
      this.due=this.inside || !this.prefs.delay ? 0 : now+this.prefs.delay*1000;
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
      if(this.detail && !view.all.some(r=>r.id===this.detail && (this.tab!=='todo'||pending(r)))) this.detail='';
      const finished=view.readOnly && this.prefs.finish && view.all.find(r=>
        this.running.has(r.id) && r.state==='done' && r.history.at(-1)?.kind==='task_complete');
      this.running=new Set(view.readOnly ? view.all.filter(r=>r.state==='busy').map(r=>r.id) : []);
      if(this.settings) return false;
      if(finished && !this.open) {
        this.expand('all',now);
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
    layout(view,demo,now,maxHeight,islandMode=this.prefs.island) {
      const todo=view.all.filter(pending);
      if(this.settings) {
        const rows=(demo?2:3)+(islandMode?3:0);
        return {open:true,settings:true,demo,count:todo.length,height:113+43*rows};
      }
      if(!this.open) return {open:false,count:todo.length,running:view.all.filter(r=>r.state==='busy').length};
      const compact=this.tab!=='todo';
      const detail=this.detail && view.all.find(r=>r.id===this.detail);
      const list=detail?[detail]:compact?view[this.tab]:todo;
      const timeline=detail && view.readOnly ? progressLines(detail,now) : [];
      const stride=detail?116+(timeline.length?12+24*timeline.length:0):compact?60:116;
      const capacity=Math.max(1,Math.min(compact?6:3,Math.floor((maxHeight-112)/stride)));
      const pages=Math.max(1,Math.ceil(list.length/capacity));
      if(this.focusId) {
        const i=list.findIndex(r=>r.id===this.focusId);
        if(i>=0) this.page=Math.floor(i/capacity);
        this.focusId='';
      }
      // A single detail card has only one page. Keep the list page for Back.
      if(!detail) this.page=Math.max(0,Math.min(this.page,pages-1));
      const page=detail?0:this.page;
      const reveal=compact || !!detail || !this.automatic;
      const rows=list.slice(page*capacity,(page+1)*capacity).map(r=>({
        id:r.id,token:token(r),name:safeName(r,demo,reveal),source:r.source,short:reveal?r.short:undefined,
        state:r.state,route:r.route,muted:r.muted,age:elapsed(r.ts,now),
        duration:detail && view.readOnly && r.progress && r.progress.start<=(r.progress.end||now) &&
          (r.progress.end || r.state==='busy') ?
          (r.progress.end?'用时 ':'已运行 ')+elapsed(r.progress.start,r.progress.end||now):'',
        input:r.state==='wait' && r.reason.includes('交互'),reason:r.reason
      }));
      const footer=demo || pages>1;
      const height=54+(rows.length?stride*rows.length:88)+(footer?44:5);
      return {open:this.open,tab:this.tab,detail:!!detail,demo,total:view.all.length,active:view.active.length,count:todo.length,
        rows,timeline,stride,page,pages,footer,height};
    }
  }
  return {State,token,pending,defaultTab,elapsed,safeName,geometry,menuGeometry,preferences,delays};
})();
if(typeof module!=='undefined') module.exports=BellIsland;
