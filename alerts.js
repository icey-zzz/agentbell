'use strict';

// Session-local state. The browser permission and our per-connection opt-in are separate.
function createAlerts(visit,redraw) {
  const el = id => document.getElementById(id);
  const inbox = new AgentBell.Inbox();
  let desktop = false, disposed = false, first = '', latest = null;
  const notifications = new Map();

  function close(id) {
    const n = notifications.get(id);
    if (!n) return;
    notifications.delete(id);
    n.onclick = n.onerror = n.onclose = null;
    n.close();
  }
  function setDesktop(on, message = '') {
    desktop = on;
    if (!desktop) for (const id of notifications.keys()) close(id);
    el('notify').setAttribute('aria-pressed',String(on));
    el('notify').textContent = on ? '关闭桌面提醒' : '开启桌面提醒';
    el('notifyMsg').hidden = !message;
    el('notifyMsg').textContent = message;
  }
  const unavailable = '桌面提醒不可用，仍可使用页内提醒和标签页计数。';
  el('notify').onclick = async () => {
    if (desktop) return setDesktop(false);
    if (!window.Notification?.requestPermission) return setDesktop(false,unavailable);
    el('notify').disabled = true;
    try {
      const allowed = Notification.permission === 'default'
        ? await Notification.requestPermission() : Notification.permission;
      if (disposed) return;
      if (allowed === 'granted') setDesktop(true,'仅为本次连接的新请求发送桌面提醒。浏览器可能延迟后台刷新。');
      else setDesktop(false,'未获得通知权限，已保留页内提醒和标签页计数。');
    } catch { if (!disposed) setDesktop(false,unavailable); }
    finally { if (!disposed) el('notify').disabled = false; }
  };

  function open(id) {
    if (disposed || !inbox.unread.has(id)) return;
    inbox.unread.delete(id);
    close(id);
    visit(id);
  }
  function send(id) {
    close(id);
    try {
      // No file name, project name, command, user label or conversation contents on the lock screen.
      const n = new Notification('AgentBell · 有会话需要查看', {
        body:'有会话可能需要确认。点击查看对应会话。', silent:true
      });
      notifications.set(id,n);
      n.onclick = () => open(id);
      n.onclose = () => { if (notifications.get(id) === n) notifications.delete(id); };
      n.onerror = () => { if (!disposed) setDesktop(false,unavailable); };
    } catch { setDesktop(false,unavailable); }
  }
  function showBanner() {
    const count = inbox.unread.size;
    first = inbox.unread.keys().next().value;
    el('alertBar').hidden = !count;
    const row = count && latest.find(r=>r.id===first);
    el('alertTitle').textContent = row ? row.name+' · 有会话需要查看' : '';
    el('alertInfo').textContent = !row ? '' : count === 1 ? '请回原窗口核实是否需要确认' : '另有 '+(count-1)+' 个会话待查看';
  }
  el('jump').onclick = () => open(first);
  function mute(row,snooze) {
    if(!row) return;
    inbox.mute(row,Date.now(),snooze);
    close(row.id);
    showBanner();
    redraw();
  }
  el('dismiss').onclick=()=>mute(latest.find(r=>r.id===first),false);
  el('notify').disabled = false;
  setDesktop(false);

  function update(list, now, source, loaded) {
    latest = list;
    const added=source==='snapshot' || !loaded ? [] : inbox.update(list,now);
    for (const row of list) {
      row.muted=inbox.status(row,now);
      row.reminder=inbox.hasReminder(row);
    }
    const waiting = list.filter(r=>AgentBell.attention.includes(r.state) && AgentBell.isActive(r,now)).length;
    document.title = (waiting && source!=='demo' ? '('+waiting+') ' : '')+'AgentBell · 本地会话看板';
    el('notify').hidden = source!=='live' || (!desktop && !list.some(r=>r.hook));
    if (source==='snapshot' || !loaded) return;
    for (const id of notifications.keys()) if (!inbox.unread.has(id)) close(id);
    showBanner();
    if (desktop && source==='live') for (const id of added) if (desktop) send(id);
  }
  function dispose() {
    disposed = true;
    setDesktop(false);
    el('alertBar').hidden = true;
    el('alertTitle').textContent = el('alertInfo').textContent = '';
    latest = null;
  }
  return {update,dispose,mute,due:()=>[...inbox.muted.values()].some(m=>m.until<=Date.now())};
}
