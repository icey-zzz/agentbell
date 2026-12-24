'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const BellWeb=require('./web-i18n.js');
const BellShared=require('./shared-i18n.js');
const {classify,labels,Inbox}=require('./engine.js');
const scenarios=require('./cases.js');
const now=1_800_000_000_000;

test('Chinese browser locales use Simplified Chinese and other locales start in English',()=>{
  for(const locale of ['zh','zh-CN','zh-Hant-TW','ZH_hans']) {
    const lang=BellWeb.create(locale);
    const {text,pick}=lang;
    assert.equal(lang.code,'zh-CN');
    assert.equal(text('等待处理'),'等待处理');
    lang.toggle();
    assert.equal(lang.code,'en');
    assert.equal(text('等待处理'),'Waiting');
    assert.equal(pick(1,2),2);
    lang.toggle();
    assert.equal(text('等待处理'),'等待处理');
  }
  for(const locale of [undefined,'en-US','fr','zho']) assert.equal(BellWeb.create(locale).code,'en');
});

test('web and native dictionaries cover all event labels, simulated steps and comparison cases',()=>{
  const inbox=new Inbox();
  const english=source=>{
    assert.ok(source);
    assert.doesNotMatch(BellShared.en(source),/[\u3400-\u9fff]/,source);
  };
  Object.values(labels).forEach(english);
  for(const sample of scenarios){
    english(sample.title);
    english(classify(sample.events,now).reason);
  }
  for(const row of scenarios.demo()) {
    english(row.name);
    const events=row.events.slice();
    for(const step of [null,...row.steps]){
      if(step) events.push({...step,ts:now});
      const state=classify(events,now);
      english(state.reason);
      for(const source of ['demo','log','live','snapshot']) english(inbox.explain(state,now,source));
    }
  }
});

test('file diagnostics preserve indices, unrelated keys do not resolve to object properties',()=>{
  const {text}=BellWeb.create('en');
  assert.match(text('文件 5 暂无可识别的状态事件。'),/^File 5 /);
  assert.match(text('文件 3 读取失败，请重新选择。'),/^File 3 /);
  for(const key of ['toString','__proto__','自定义标签']) assert.equal(text(key),key);
});
