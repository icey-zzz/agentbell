'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {createReader} = require('./recent.cjs');
const {day, Inbox, classify} = require('../engine.js');
const {hash, project} = require('../adapters.cjs');
const menu = require('../menu-model.js');

const one = '12345678-1234-4321-abcd-987654321abc';
const two = '12345678-1234-4321-abcd-987654321def';
const key = id => 'codex:' + hash(id);
const jsonl = data => JSON.stringify(data) + '\r\n';

function fixture(t) {
  const home = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'agentbell 读写测试 '));
  t.after(() => fs.rmSync(home, {recursive:true, force:true}));
  const dir = path.join(home, 'sessions', '2026', '02', '17');
  fs.mkdirSync(dir, {recursive:true});
  const now = Date.now();
  const make = (id, extra = {}, time = '11-05-07') => {
    const file = path.join(dir, 'rollout-2026-02-17T' + time + '-' + id + '.jsonl');
    const payload = {id, source:'vscode', originator:'Codex Desktop', cwd:'PRIVATE', ...extra};
    fs.writeFileSync(file, jsonl({type:'session_meta', payload}) + event('turn_started'));
    return file;
  };
  function event(type, turn_id='turn-1', dt=-100) {
    return jsonl({type:'event_msg', payload:{type, turn_id, message:'PRIVATE😺'}, timestamp:new Date(now+dt)});
  }
  const opts = {env:{CODEX_HOME:home}, now};
  const reader = createReader();
  const scan = extra => reader.scan({...opts, ...extra});
  const resolve = (binding, extra) => reader.resolve(key(one), binding, {...opts, ...extra});
  return {make, event, home, now, scan, resolve, opts, reader};
}

test('Windows recent combines a Desktop log with its matching hook without exposing private fields', t => {
  const {make, event, home, now, scan, resolve} = fixture(t);
  const file = make(one);
  fs.appendFileSync(file, jsonl({type:'response_item',payload:{text:'PRIVATE',type:'PermissionPrompt'}}) +
    jsonl({agentbell:2,source:'claude',session:hash('wrong'),kind:'PermissionPrompt',ts:now}));
  const index = path.join(home, 'session_index.jsonl');
  fs.writeFileSync(index, jsonl({id:one,thread_name:'  API\n\u202e测试  '}) +
    jsonl({id:two,thread_name:'PRIVATE'}) + jsonl({id:one,preview:'PRIVATE'}));
  const feed = scan();
  const id = key(one), binding = feed.routes.get(id);
  assert.equal(feed.note, '');
  assert.equal(feed.sessions.length, 1);
  assert.equal(feed.sessions[0].id, id);
  assert.equal(feed.sessions[0].name, 'API 测试');
  assert.deepEqual(feed.sessions[0].events.map(e => e.kind), ['task_started']);
  assert.doesNotMatch(JSON.stringify([feed.sessions, ...feed.routes]), /PRIVATE|12345678|rollout-/);
  assert.equal(resolve(binding), 'codex://threads/' + one);
  const hook = project({hook_event_name:'PermissionRequest',session_id:one,turn_id:'turn-1'},now);
  const combined = menu.withPeers(feed, menu.decode(jsonl(hook)), true);
  const snapshot = menu.snapshot(combined, now, new Inbox());
  assert.equal(snapshot.all.length, 1);
  assert.equal(snapshot.counts.verify, 1);
  assert.equal(snapshot.waiting, 0);
  assert.match(scan({titles:false}).sessions[0].name, /^Codex · [a-f0-9]{8}$/);
  fs.appendFileSync(index, JSON.stringify({id:one,thread_name:'Renamed'}));
  assert.equal(scan().sessions[0].name, 'Renamed');
  fs.appendFileSync(file, event('turn_complete','turn-1',0));
  assert.equal(classify(scan().sessions[0].events,now).state,'done');
  assert.equal(resolve(binding), 'codex://threads/' + one);
});

test('Windows recent refuses stale, forged, re-used or duplicate destinations at click time', t => {
  const {make, home, now, scan, resolve} = fixture(t);
  const file = make(one), id = key(one);
  const binding = scan().routes.get(id);
  assert.ok(binding);
  assert.equal(resolve('codex://threads/' + one), null);
  assert.equal(resolve(binding, {now:now + 2*day}), null);
  const other = make(one, {}, '11-05-08');
  assert.equal(resolve(binding), null);
  assert.equal(scan().sessions.length, 0);
  fs.unlinkSync(other);
  const active = scan().routes.get(id);
  fs.renameSync(file, path.join(home, 'original'));
  make(one);
  assert.equal(resolve(active), null);
  const replacement = scan().routes.get(id);
  assert.ok(replacement && replacement !== active);
  make(one, {originator:'Codex CLI',source:'cli'});
  assert.equal(resolve(replacement), null);
  assert.equal(scan().sessions.length, 1);
  assert.equal(scan().routes.size, 0);
  make(one, {id:two});
  assert.equal(scan().sessions.length, 0);
  make(one, {id:one+'?open=other'});
  assert.equal(scan().sessions.length, 0);
});

test('Windows recent filters children and archives before peer hooks, but retains a user fork', t => {
  const {make, home, scan, now, resolve} = fixture(t);
  make(one, {thread_source:'guardian_review'});
  const file = make(two, {forked_from_id:one});
  const first = scan();
  assert.deepEqual(first.sessions.map(s => s.id), [key(two)]);
  assert.ok(first.hidden.has(key(one)));
  const peer = menu.decode(jsonl(project({hook_event_name:'PreToolUse',session_id:one},now)));
  assert.equal(menu.withPeers(first, peer, true).sessions.length, 1);
  fs.mkdirSync(path.join(home, 'archived_sessions'));
  fs.renameSync(file, path.join(home,'archived_sessions',path.basename(file)));
  make(one, {source:{subagent:{}}});
  const next = scan();
  assert.equal(next.sessions.length, 0);
  assert.deepEqual(next.hidden, new Set([key(one),key(two)]));
  make(one);
  const active = scan().routes.get(key(one));
  assert.ok(active);
  make(one, {parent_thread_id:two});
  assert.equal(resolve(active), null);
});

test('Windows recent follows complete records, suppresses stale turns and handles truncation', t => {
  const {make, event, now, scan} = fixture(t);
  const file = make(one);
  const events = () => scan().sessions[0].events;
  assert.equal(classify(events(),now).state, 'busy');
  const bytes = Buffer.from(event('turn_complete'));
  const split = bytes.indexOf('😺') + 2;
  fs.appendFileSync(file, bytes.subarray(0,split));
  assert.equal(classify(events(),now).state, 'busy');
  fs.appendFileSync(file, bytes.subarray(split));
  assert.equal(classify(events(),now).state, 'done');
  fs.appendFileSync(file, event('task_started','next') + event('turn_complete','turn-1'));
  assert.equal(classify(events(),now).state, 'busy');
  fs.appendFileSync(file, event('task_complete','next') + event('token_count','next').repeat(700));
  assert.ok(events().length <= 512);
  assert.equal(events()[0].kind,'task_started');
  assert.equal(classify(events(),now).state, 'done');
  make(one);
  assert.equal(events().length, 1);
  fs.utimesSync(file, new Date(now), new Date(now - 2*day));
  assert.equal(scan().sessions.length,0);
  fs.utimesSync(file, new Date(now), new Date(now + 60000));
  assert.equal(scan().routes.size,0);
});

test('Windows recent rejects links, relative roots, wrong folders and oversized metadata', t => {
  const {make, home, scan} = fixture(t);
  const file = make(one);
  const other = path.join(home,'linked');
  fs.linkSync(file, other);
  assert.equal(scan().sessions.length,0);
  fs.unlinkSync(other);
  assert.equal(scan({env:{CODEX_HOME:'.'}}).sessions.length,0);
  const wrong = path.join(path.dirname(file),path.basename(file).replace('02-17','02-18'));
  fs.renameSync(file,wrong);
  assert.equal(scan().sessions.length,0);
  make(one, {extra:'x'.repeat(131072)});
  assert.equal(scan().routes.size,0);
  const dir = path.join(home, 'sessions');
  fs.renameSync(dir,other);
  fs.symlinkSync(other,dir,process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(scan().sessions.length,0);
  assert.equal(scan().note, 'partial');
});

test('Windows live model returns a verified desktop URL only on explicit action, not in snapshots', t => {
  const {createModel} = require('./model.cjs');
  const hooks = require('./hooks.cjs');
  const {make, now, home, scan, opts, reader} = fixture(t);
  const file = make(one);
  const env = {USERPROFILE:home};
  const model = createModel({
    reader:{scan, resolve:(id, binding, options) => reader.resolve(id,binding,{...opts,...options})},
    hooks:{scan:() => hooks.scan({env, now})}, clock:() => now,
    locale:'en', canOpen:() => true, saved:{live:true}
  });
  const initial = model.refresh();
  assert.equal(initial.running, 1);
  assert.equal(initial.rows[0].resume, true);
  assert.equal(model.action('resume', initial.rows[0].key), 'codex://threads/' + one);
  hooks.record('codex', {session_id:one, hook_event_name:'PermissionRequest', turn_id:'turn-1'}, env, now);
  hooks.record('claude', {session_id:one, hook_event_name:'Notification', notification_type:'permission_prompt'}, env, now);
  const updated = model.refresh();
  assert.deepEqual(updated.rows.map(row => row.state), ['wait','verify']);
  assert.equal(updated.waiting, 1);
  assert.equal(updated.rows[0].resume, false);
  assert.equal(model.action('resume',initial.rows[0].key),false);
  assert.doesNotMatch(JSON.stringify([initial,updated,model.settings()]), /PRIVATE|12345678|rollout-|codex:\/\/threads|turn-1/);
  fs.unlinkSync(file);
  assert.equal(model.action('resume',updated.rows[1].key),false);
});
