'use strict';
// The desktop observer exposes one transient app-level row, never a conversation ID.
// Returning from a desktop row activates an existing app, never a guessed window.
const BellDesktop=(()=>{
  const bundles={
    'gemini-app':'com.google.GeminiMacOS',
    antigravity:'com.google.antigravity',
    'antigravity-ide':'com.google.antigravity-ide',
    trae:'com.trae.app',
    'trae-cn':'cn.trae.app'
  };
  const containers=['AXWindow','AXGroup','AXSplitGroup','AXScrollArea'];
  function generating(windows,read,clock=Date.now) {
    const deadline=clock()+250;
    const queue=windows.slice(0,8);
    for(let i=0;i<queue.length && i<180 && clock()<deadline;i++) {
      const item=queue[i];
      const role=read(item,'AXRole');
      if(role==='AXButton' && read(item,'AXIdentifier')==='stop_button') return true;
      if(containers.includes(role)) {
        const children=read(item,'AXChildren');
        if(Array.isArray(children)) queue.push(...children.slice(0,180-queue.length));
      }
    }
    return false;
  }
  function running(key) {
    if(!Object.hasOwn(bundles,key)) return null;
    const list=$.NSRunningApplication.runningApplicationsWithBundleIdentifier(bundles[key]);
    return Number(list.count)===1 ? list.objectAtIndex(0) : null;
  }
  function access() {
    ObjC.import('ApplicationServices');
    return Boolean($.AXIsProcessTrusted());
  }
  function value(node,attr) {
    const result=Ref();
    if(Number($.AXUIElementCopyAttributeValue(node,attr,result))!==0) return null;
    return result[0].js;
  }
  function probe(enabled,lookup=running,trusted=access,scan=readPanel) {
    if(!enabled) return {status:''};
    try {
      const app=lookup('gemini-app');
      if(!app) return {status:'Gemini 未运行'};
      if(!trusted()) return {status:'需手动允许辅助功能 · 未观察窗口'};
      const busy=scan(app);
      if(busy===null) return {status:'未找到可观察的 Gemini 窗口'};
      if(!busy) return {status:'未检测到生成 · 不推断完成'};
      return {status:'正在生成',pid:Number(app.processIdentifier)};
    } catch { return {status:'窗口状态不可用 · 请检查辅助功能权限'}; }
  }
  function readPanel(app) {
    const target=$.AXUIElementCreateApplication(Number(app.processIdentifier));
    if(Number($.AXUIElementSetMessagingTimeout(target,0.1))!==0) return null;
    const windows=value(target,'AXWindows');
    return windows?.length ? generating(windows,value) : null;
  }
  function attach(row,key,lookup=running) {
    if(!Object.hasOwn(bundles,key) || row.route || row.history.at(-1)?.kind==='SessionEnd') return;
    if(row.source!==(key==='antigravity-ide'?'antigravity':key)) return;
    const app=lookup(key);
    if(!app) return;
    row.route='app';
    row.app=key;
    row.routeKey=row.id;
    row.binding=String(app.processIdentifier);
  }
  function activate(row,lookup=running) {
    if(row?.route!=='app' || !Object.hasOwn(bundles,row.app)) return false;
    const app=lookup(row.app);
    return !!app && String(app.processIdentifier)===row.binding && !!app.activateWithOptions(2);
  }
  return {probe,generating,attach,activate,access};
})();
if(typeof module!=='undefined') module.exports=BellDesktop;
