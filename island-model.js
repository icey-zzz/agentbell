'use strict';
// Platform independent. Only an explicit prompt or a requested reminder may interrupt work.
const BellIsland = (() => {
  const pending = r => !r.muted && (r.state==='wait' || !!r.reminder);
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
  class State {
    constructor() { this.reset(); }
    reset() {
      this.open=false;
      this.tab='todo';
      this.page=0;
      this.detail='';
      this.due=0;
      this.inside=false;
      this.ready=false;
      this.focusId='';
    }
    expand(tab,now) {
      this.open=true;
      this.tab=tab;
      this.focusId='';
      this.page=0;
      this.detail='';
      this.due=this.inside?0:now+7000;
    }
    collapse() {
      this.open=false;
      this.detail='';
      this.page=0;
      this.due=0;
    }
    hover(inside,now) {
      this.inside=inside;
      if(this.open) this.due=inside?0:now+700;
      else this.due=inside?now+220:0;
    }
    tick(now) {
      if(!this.due || now<this.due) return;
      this.due=0;
      if(this.open) this.collapse();
      else if(this.inside) this.expand(this.ready?'todo':'all',now);
    }
    update(view,allow,now) {
      const before=this.ready;
      this.ready=view.all.some(pending);
      if(this.detail && !view.all.some(r=>r.id===this.detail && (this.tab==='all'||pending(r)))) this.detail='';
      if(!this.ready && before && this.tab==='todo' && !this.detail) this.collapse();
      if(!allow || !view.added.length) return false;
      const added=new Set(view.added);
      const fresh=view.all.find(r=>pending(r) && added.has(r.id));
      if(!fresh) return false;
      // Never replace a list underneath the user's pointer.
      if(this.open && this.inside) return false;
      this.expand('todo',now);
      this.focusId=fresh.id;
      return true;
    }
    layout(view,demo,now,maxHeight) {
      const todo=view.all.filter(pending);
      if(!this.open) return {open:false,count:todo.length};
      const all=this.tab==='all';
      const detail=this.detail && view.all.find(r=>r.id===this.detail);
      const list=detail?[detail]:all?view.all:todo;
      const stride=detail?116:all?60:116;
      const capacity=Math.max(1,Math.min(all?6:3,Math.floor((maxHeight-112)/stride)));
      const pages=Math.max(1,Math.ceil(list.length/capacity));
      if(this.focusId) {
        const i=list.findIndex(r=>r.id===this.focusId);
        if(i>=0) this.page=Math.floor(i/capacity);
        this.focusId='';
      }
      this.page=Math.max(0,Math.min(this.page,pages-1));
      const rows=list.slice(this.page*capacity,(this.page+1)*capacity).map(r=>({
        id:r.id,token:token(r),name:safeName(r,demo,all||!!detail),source:r.source,
        state:r.state,route:r.route,muted:r.muted,age:elapsed(r.ts,now),
        input:r.state==='wait' && r.reason.includes('交互'),reason:r.reason
      }));
      const footer=demo || pages>1;
      const height=54+(rows.length?stride*rows.length:88)+(footer?44:5);
      return {open:this.open,all,detail:!!detail,demo,total:view.all.length,count:todo.length,
        rows,stride,page:this.page,pages,footer,height};
    }
  }
  return {State,token,pending,elapsed,safeName};
})();
if(typeof module!=='undefined') module.exports=BellIsland;
