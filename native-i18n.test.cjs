'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const ui=require('./native-i18n.js');
const menu=require('./menu-model.js');
const island=require('./island-model.js');
const engine=require('./engine.js');

test('Native preference overrides the system locale, including on a non-English Mac',()=>{
  for(const locale of ['zh','zh-Hans-CN','zh_TW','ZH-hant']) assert.equal(ui.select(null,locale),'zh');
  for(const locale of ['en-US','fr','ja-JP',undefined,'zhang']) assert.equal(ui.select(null,locale),'en');
  assert.equal(ui.select('en','zh-Hans'),'en');
  assert.equal(ui.select('zh','fr'),'zh');
  assert.equal(ui.select('invalid','zh-Hans'),'zh');
});

test('Switching language reuses the same session IDs and does not translate user titles',()=>{
  const id='gemini:0123456789ab', cache=new Map();
  const row={id,name:'会话 · 01234567',history:[{kind:'SessionStart'}]};
  ui.use('en');
  menu.nameHooks([row],{[id]:{title:'执行中'}},new Map(),true,cache,ui.t);
  assert.equal(row.name,'执行中');
  assert.equal(island.safeName(row,false,true,ui.t),'执行中');
  assert.equal(island.safeName(row,false,false,ui.t),'Session · 01234567');
  menu.nameHooks([row],{[id]:{title:'设置',summary:true}},new Map(),true,cache,ui.t);
  assert.equal(row.name,'Summary · 设置');
  row.history.push({kind:'SessionEnd'});
  ui.use('zh');
  menu.nameHooks([row],{},new Map(),true,cache,ui.t);
  assert.equal(row.name,'摘要 · 设置');
  assert.equal(row.id,id);
});

test('English demo localizes every state, notice, reason and count without changing alert identity',()=>{
  ui.use('en');
  for(let step=0;step<=3;step++) {
    const inbox=new engine.Inbox();
    const snapshot=()=>menu.snapshot(menu.example(step,ui.t),menu.demoTime,inbox,menu.demoTime,{translate:ui.t});
    const v=snapshot();
    const text=[v.summary,menu.badge(v,false,true,ui.t).label,ui.t(menu.demoButtons[step])];
    for(const r of v.all) text.push(r.name,ui.t(r.reason),ui.t(menu.names[r.state]),ui.t(inbox.explain(r,menu.demoTime,'demo')));
    assert.doesNotMatch(text.join(' '),/[\u4e00-\u9fff]/);
    ui.use('zh');
    const zh=snapshot();
    assert.deepEqual(zh.all.map(r=>r.id),v.all.map(r=>r.id));
    assert.deepEqual(zh.added,[]);
    assert.match(zh.summary,/执行中/);
    ui.use('en');
  }
});

test('Native formatting keeps command text and file paths verbatim',()=>{
  ui.use('en');
  assert.equal(ui.duration('已运行 1 分 02 秒'),'Running 1m 02s');
  assert.equal(ui.duration('2 小时前'),'2h ago');
  assert.equal(ui.recap('离开 42 分钟   ·   1 待回应   1 新完成'),'Away 42m   ·   1 waiting   1 done');
  assert.equal(ui.note('待读取 · 2 份日志进度不完整'),'待读取 · Incomplete logs: 2');
  assert.equal(ui.preview('Gemini 桌面端 · /设置/日志\nnode /设置/日志\n无需更改。'),
    'Gemini desktop · /设置/日志\nnode /设置/日志\nNo changes needed.');
  ui.use('zh');
  assert.equal(ui.t('设置'),'设置');
});
