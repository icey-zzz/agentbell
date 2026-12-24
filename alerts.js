'use strict';

// Session-local state. The browser permission and our per-connection opt-in are separate.
function createAlerts(visit,redraw,language) {
  const {text:t,pick:L}=language;
  let desktopMessage='';
  const el = id => document.getElementById(id);
  const inbox = new AgentBell.Inbox();
  let delivery = 'page', disposed = false, first = '', latest = null;
  const notifications = new Map();

  function close(id) {
    const n = notifications.get(id);
    if (!n) return;
    notifications.delete(id);
    n.onclick = n.onerror = n.onclose = null;
    n.close();
  }
  function setDesktop(mode, message = '') {
    delivery = mode;
    desktopMessage=message;
    const on = delivery === 'browser';
    if (!on) for (const id of notifications.keys()) close(id);
    el('notify').setAttribute('aria-pressed',String(on));
    el('notify').textContent = t(on ? '关闭桌面提醒' : '开启桌面提醒');
    el('notifyMsg').hidden = !message;
    el('notifyMsg').textContent = t(message);
  }
  const unavailable = '桌面提醒不可用，仍可使用页内提醒和标签页计数。';
  el('notify').onclick = async () => {
    if (delivery==='browser') return setDesktop('page');
    if (!window.Notification?.requestPermission) return setDesktop('unavailable',unavailable);
    el('notify').disabled = true;
    try {
      const allowed = Notification.permission === 'default'
        ? await Notification.requestPermission() : Notification.permission;
      if (disposed) return;
      if (allowed === 'granted') setDesktop('browser','仅为本次连接的新请求发送桌面提醒。浏览器可能延迟后台刷新。');
      else setDesktop('unavailable','未获得通知权限，已保留页内提醒和标签页计数。');
    } catch { if (!disposed) setDesktop('unavailable',unavailable); }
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
    if (delivery!=='browser') return inbox.record(id,delivery);
    let n;
    try {
      // No file name, project name, command, user label or conversation contents on the lock screen.
      n = new Notification(t('AgentBell · 有会话需要查看'), {
        body:t('有会话可能需要确认。点击查看对应会话。'), silent:true
      });
    } catch {
      setDesktop('unavailable',unavailable);
      inbox.record(id,delivery);
      return;
    }
    const amend = inbox.record(id,'browser');
    notifications.set(id,n);
    n.onclick = () => open(id);
    n.onclose = () => { if (notifications.get(id) === n) notifications.delete(id); };
    n.onerror = () => {
      if (disposed || notifications.get(id)!==n) return;
      amend('unavailable');
      setDesktop('unavailable',unavailable);
      redraw();
    };
  }
  function showBanner() {
    const count = inbox.unread.size;
    first = inbox.unread.keys().next().value;
    el('alertBar').hidden = !count;
    const row = count && latest.find(r=>r.id===first);
    el('alertTitle').textContent = row ? row.name+' · '+t('有会话需要查看') : '';
    el('alertInfo').textContent = !row ? '' : count === 1 ? t('请回原窗口核实是否需要确认') :
      L('另有 '+(count-1)+' 个会话待查看',(count-1)+(count===2?' more session':' more sessions')+' to review');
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
  setDesktop('page');

  function update(list, now, source, loaded) {
    latest = list;
    const tracked=source==='live' ? list.filter(r=>r.hook) : list;
    const added=source==='snapshot' || !loaded ? [] : inbox.update(tracked,now);
    for (const row of list) {
      row.muted=inbox.status(row,now);
      row.reminder=inbox.hasReminder(row);
    }
    const waiting = list.filter(r=>AgentBell.attention.includes(r.state) && AgentBell.isActive(r,now)).length;
    document.title = (waiting && source!=='demo' ? '('+waiting+') ' : '')+t('AgentBell · 本地会话看板');
    el('notify').hidden = source!=='live' || (delivery!=='browser' && !list.some(r=>r.hook));
    if (source==='snapshot' || !loaded) return;
    for (const id of notifications.keys()) if (!inbox.unread.has(id)) close(id);
    showBanner();
    if (source==='live') for (const id of added) send(id);
  }
  function explain(row,now,source) {
    return t(inbox.explain(row,now,source==='live' && !row.hook ? 'log' : source));
  }
  function dispose() {
    disposed = true;
    setDesktop('page');
    el('alertBar').hidden = true;
    el('alertTitle').textContent = el('alertInfo').textContent = '';
    latest = null;
  }
  return {update,dispose,mute,explain,localize:()=>setDesktop(delivery,desktopMessage),due:()=>[...inbox.muted.values()].some(m=>m.until<=Date.now())};
}
