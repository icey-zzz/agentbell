'use strict';
// Deliberately self-contained. All data in this preview is fictional.
const $ = selector => document.querySelector(selector);
const rows = [
  ['claude', 'Claude Code', 'Refactor checkout', '重构结算流程', 'The checkout tests are ready to run.', '结算模块的测试已准备好。'],
  ['codex', 'Codex', 'Connect the API', '联调接口', 'Checking the response format…', '正在检查响应格式…'],
  ['gemini', 'Gemini CLI', 'Review the tests', '检查测试用例', 'Reviewing edge cases…', '正在检查边界条件…'],
  ['pi', 'Pi', 'Update the docs', '更新文档', 'The setup guide is ready for review.', '上手指南已更新，可以检查。']
];
const cat = $('#cat'), panel = $('#sessions'), desktop = $('.desktop');
const copy = [...document.querySelectorAll('[data-zh]')].map(el => [el, el.innerHTML]);
let zh = /^zh/i.test(navigator.language);
let state = 'waiting', selected = -1, expanded = true, tab = 'active', timer;
const t = (en, cn) => zh ? cn : en;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
function translate() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en';
  document.title = t('AgentBell — A menu bar cat for coding agents','AgentBell · 在菜单栏看哪个助手在等你');
  for (const [el, en] of copy) el.innerHTML = zh ? el.dataset.zh : en;
  $('#language').textContent = t('中文','English');
  $('#language').lang = t('zh-CN','en');
  $('.guide').href = 'https://github.com/icey-zzz/agentbell' +
    t('#connect-your-agents','/blob/main/README.zh-CN.md#接入日常环境');
  render();
}
function render(focus) {
  const waiting = state === 'waiting';
  const count = waiting ? 2 : 3;
  desktop.classList.toggle('wait', waiting);
  panel.hidden = !expanded;
  cat.setAttribute('aria-expanded', String(expanded));
  cat.setAttribute('aria-label', t((expanded?'Collapse':'Expand')+' demo, '+count+' running, '+Number(waiting)+' waiting',
    (expanded?'收起':'展开')+'演示，执行中 '+count+'，等待回应 '+Number(waiting)));
  $('#running').textContent = count;
  const hint = $('.hint');
  hint.textContent = !expanded ? t('Click the cat to see the sessions.','点小猫，看看有哪些会话。') :
    selected >= 0 ? t('Sample session only. Nothing runs on your Mac.','这是模拟会话，不会在电脑上执行命令。') :
    waiting ? t('Try it — click Refactor checkout to see the request.','点「重构结算流程」，看看助手在等什么。') :
    t('The dot is gone. All three tasks are running.','橙点消失了，三个任务都在执行中。');
  const demo = '<small>'+t('DEMO','演示')+'</small>';
  if (selected >= 0) {
    const r = rows[selected];
    const prompt = selected === 0 && waiting;
    const description = prompt ? t('Run the checkout tests?','要运行结算模块的测试吗？') :
      selected === 0 ? t('Running the checkout tests…','正在运行结算模块的测试…') : t(r[4],r[5]);
    panel.innerHTML = '<div class="bar"><button data-action="back">‹ '+t('Sessions','会话')+'</button>'+demo+
      '</div><div class="detail"><small>'+r[1]+'</small><h3>'+t(r[2],r[3])+'</h3><p>'+description+'</p>'+
      (prompt ? '<code>npm test -- checkout</code><button data-action="resolve">'+t('Simulate reply','模拟已回应')+'</button>' : '')+'</div>';
  } else {
    const controls = [['active',t('Active','活跃'),3],['wait',t('Inbox','待处理'),Number(waiting)],['all',t('All','全部'),4]];
    panel.innerHTML = '<div class="bar">'+controls.map(([id,title,n]) =>
      '<button data-action="'+id+'" aria-pressed="'+(tab===id)+'">'+title+' '+n+'</button>').join('')+demo+'</div>';
    rows.forEach(([icon,name,en,cn], i) => {
      const hot = i===0 && waiting, done = i===3;
      if (tab==='wait' && !hot || tab==='active' && done) return;
      const status = hot ? t('Needs approval','等待授权') : done ? t('Done','已完成') : t('Running','执行中');
      panel.insertAdjacentHTML('beforeend','<button class="session'+(hot?' hot':'')+'" data-action="row-'+i+'">'+
        '<img src="assets/'+icon+'.png" alt="'+name+'"><span><b>'+t(en,cn)+'</b><small>'+name+' · '+
        (hot?t('36s','36 秒'):done?t('1m ago','1 分钟前'):t('just now','刚刚'))+'</small></span>'+
        '<span class="state '+(hot?'orange':done?'done':'')+'">'+status+'</span></button>');
    });
    if (tab==='wait' && !waiting) panel.insertAdjacentHTML('beforeend','<div class="detail"><h3>'+t('All caught up','暂无待处理')+'</h3></div>');
  }
  if (focus) panel.querySelector('[data-action="'+focus+'"]')?.focus({preventScroll:true});
}
function poseCat(frame) {
  cat.querySelectorAll('img').forEach((img,i)=>{img.hidden=i!==frame;});
}
function ring() {
  if (reduce.matches) return;
  let pose=0;
  const frames=[1,2,1,2,0];
  cat.classList.add('ring');
  const tick=()=>{
    poseCat(frames[pose++]);
    if (pose<frames.length) timer=setTimeout(tick,135);
    else cat.classList.remove('ring');
  };
  tick();
}
function replay() {
  clearTimeout(timer);
  cat.classList.remove('ring');
  poseCat(0);
  selected=-1;
  state='running';
  expanded=false;
  tab='active';
  render();
  function prompt() {
    state='waiting';
    selected=-1;
    tab='active';
    expanded=true;
    render();
    ring();
  }
  if (reduce.matches) prompt();
  else timer=setTimeout(prompt,850);
}
$('#language').onclick=()=>{zh=!zh;translate();};
$('#retry').onclick=replay;
cat.onclick=()=>{expanded=!expanded;render();};
panel.onclick=event=>{
  const action=event.target.closest('button')?.dataset.action;
  if (!action) return;
  if (action.startsWith('row-')) {
    selected=Number(action.slice(4));
    render(selected===0 && state==='waiting'?'resolve':'back');
  } else if (action==='back') {
    const last=selected;
    selected=-1;
    render('row-'+last);
  } else if (action==='resolve') {
    state='running';
    selected=-1;
    tab='active';
    render('row-0');
  } else {
    tab=action;
    render(tab);
  }
};
translate();
ring();
