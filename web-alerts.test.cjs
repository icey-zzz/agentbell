'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const AgentBell = require('./engine.js');

const script=fs.readFileSync(require.resolve('./alerts.js'),'utf8');
const now=1_800_000_000_000;

// Exercise the page's own notification handlers without permission prompts or a desktop.
function page(mode='granted') {
  const elements={}, sent=[];
  const document={getElementById(id){return elements[id]??={setAttribute(){}};}};
  class Notification {
    static permission=mode==='throws'?'granted':mode;
    static requestPermission=assert.fail;
    constructor(title,options) {
      if(mode==='throws') throw new Error('unavailable');
      sent.push(this);
      this.text=title+options.body;
    }
    close() {}
  }
  const create=vm.runInNewContext(script+'\ncreateAlerts',{AgentBell,document,Notification,window:{Notification}});
  let redraws=0;
  const language=require('./web-i18n.js').create('zh-CN');
  const alerts=create(assert.fail,()=>redraws++,language);
  function refresh(turn,source='live',hook=true) {
    const events=[{kind:'PermissionPrompt',ts:now,turn}];
    const row={id:'private-id',name:'private-name',hook,...AgentBell.classify(events,now)};
    alerts.update([row],now,source,true);
    return alerts.explain(row,now,source);
  }
  alerts.update([],now,'live',true);
  return {refresh,elements,sent,redraws:()=>redraws,toggle(){language.toggle();alerts.localize()}};
}

test('Web alerts keep the original channel across redraws and changes to notification settings',async()=>{
  const {refresh,elements,sent}=page();
  const first=refresh('first');
  assert.match(first,/页内/);
  await elements.notify.onclick();
  assert.equal(refresh('first'),first);
  assert.equal(sent.length,0);
  const next=refresh('next');
  assert.match(next,/浏览器/);
  assert.doesNotMatch(next,/已送达/);
  assert.doesNotMatch(sent[0].text,/private/);
  assert.equal(refresh('next'),next);
  assert.equal(sent.length,1);
  await elements.notify.onclick();
  assert.equal(refresh('next'),next);
  assert.equal(refresh('third'),first);
});

test('Web alerts ignore a late error and keep the banner if the new request fails',async()=>{
  const {refresh,elements,sent,redraws}=page();
  await elements.notify.onclick();
  refresh('first');
  const staleError=sent[0].onerror;
  const next=refresh('next');
  staleError();
  assert.equal(redraws(),0);
  assert.equal(refresh('next'),next);
  sent[1].onerror();
  assert.equal(redraws(),1);
  assert.match(refresh('next'),/不可用/);
  assert.equal(elements.alertBar.hidden,false);
  assert.equal(sent.length,2);
});

test('Web alerts fall back to the page on denied permission or a rejected constructor',async()=>{
  for (const permission of ['denied','throws']) {
    const {refresh,elements,sent}=page(permission);
    await elements.notify.onclick();
    assert.match(refresh('first'),/不可用/);
    assert.equal(elements.alertBar.hidden,false);
    assert.equal(sent.length,0);
  }
});

test('Demo, ordinary logs and snapshots never send a desktop notification',()=>{
  for (const [source,hook,reason] of [['demo',false,/演示|模拟/],['snapshot',true,/快照/],['live',false,/只读日志/]]) {
    const {refresh,elements,sent}=page();
    assert.match(refresh('first',source,hook),reason);
    assert.equal(elements.notify.hidden,true);
    assert.equal(sent.length,0);
  }
});

test('switching languages does not resend alerts or expose session names on the desktop', async()=>{
  const {elements,refresh,sent,toggle}=page();
  await elements.notify.onclick();
  toggle();
  assert.equal(elements.notify.textContent,'Turn off alerts');
  assert.match(refresh('one'),/^[^一-鿿]+$/);
  assert.equal(sent.length,1);
  assert.doesNotMatch(sent[0].text,/private|[一-鿿]/);
  assert.match(elements.alertTitle.textContent,/private-name · Needs attention/);
  toggle();
  refresh('one');
  assert.match(elements.alertTitle.textContent,/有会话需要查看/);
  assert.equal(sent.length,1);
});
