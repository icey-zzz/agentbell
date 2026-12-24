'use strict';
// Read-only discovery for the Windows panel. No hook installation, log copies
// or URL handling. Only the main process sees paths and navigation metadata.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {day, codexChild} = require('../engine.js');
const {hash} = require('../adapters.cjs');
const menu = require('../menu-model.js');
const {local, directory} = require('./hooks.cjs');

const headerLimit = 128 * 1024, logLimit = 16 * 1024 * 1024, indexLimit = 2 * 1024 * 1024;
const stat = file => fs.lstatSync(file, {bigint:true, throwIfNoEntry:false});
const regular = st => st?.isFile() && st.nlink === 1n && st.size <= BigInt(Number.MAX_SAFE_INTEGER);
const identity = st => [st.dev, st.ino, st.birthtimeNs].join('/');
const stamp = st => [identity(st), st.mtimeNs, st.ctimeNs, st.size].join('/');
const slash = p => p.split(path.sep).join('/');

function homeFor(env) {
  const profile = env.USERPROFILE || (process.platform !== 'win32' && env.HOME) || os.homedir();
  return local(env.CODEX_HOME || path.join(profile, '.codex'));
}

function entries(dir) {
  const st = stat(dir);
  if (!st) return [];
  if (!st.isDirectory()) throw Error('Unexpected directory link');
  return fs.readdirSync(dir, {withFileTypes:true});
}

function discover(home, now) {
  const files = new Map(), hidden = new Set();
  if (!directory(home, false)) return {files, hidden};
  // An archived thread can still have recent hook events. Read names only.
  for (const entry of entries(path.join(home, 'archived_sessions'))) {
    const match = /^rollout-.*-([a-f0-9-]{36})\.jsonl(?:\.zst)?$/i.exec(entry.name);
    if (match) hidden.add('codex:' + hash(match[1]));
  }
  function visit(dir, depth) {
    for (const entry of entries(dir)) {
      const file = path.join(dir, entry.name);
      if (depth < 3) {
        if (entry.isDirectory() && (depth ? /^\d{2}$/ : /^\d{4}$/).test(entry.name))
          visit(file, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const thread = menu.logThread(slash(file), slash(home));
      if (!thread) continue;
      const st = stat(file);
      if (!regular(st) || now - Number(st.mtimeMs) >= day || Number(st.mtimeMs) > now + 30000) continue;
      const id = 'codex:' + hash(thread);
      if (files.has(id)) hidden.add(id);
      if (hidden.has(id)) continue;
      const binding = hash(JSON.stringify([file, identity(st)]));
      files.set(id, {id, file, thread, st, binding});
    }
  }
  visit(path.join(home, 'sessions'), 0);
  for (const id of hidden) files.delete(id);
  return {files, hidden};
}

// Windows has no POSIX ownership bits. Check the opened file against the
// original non-link entry, including its full-width NTFS file identifier.
function readFile(file, st, read) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const opened = fs.fstatSync(fd, {bigint:true});
    if (!regular(opened) || identity(opened) !== identity(st))
      throw Error('File replaced');
    return read((start, end) => {
      const buf = Buffer.alloc(end - start);
      if (buf.length && fs.readSync(fd, buf, 0, buf.length, start) !== buf.length)
        throw Error('Short read');
      return buf;
    }, Number(st.size));
  } finally { fs.closeSync(fd); }
}

function metadata(read, size, thread) {
  const head = read(0, Math.min(size, headerLimit));
  const end = head.indexOf(10);
  if (end < 0) throw Error('Missing metadata');
  const {type, payload} = JSON.parse(head.toString('utf8', 0, end));
  if (type !== 'session_meta' || payload?.id !== thread) throw Error('Mismatched thread');
  return {child:codexChild(payload), desktop:payload.source === 'vscode' && payload.originator === 'Codex Desktop'};
}

// Ignore a partial line at either edge. The cursor stays before an unfinished
// record, including when a writer pauses inside a multibyte character.
function lines(read, size, limit, cursor = 0, index = false) {
  const offset = Math.max(cursor, size - limit - 1);
  const bytes = read(offset, size);
  const start = offset === cursor ? 0 : bytes.indexOf(10) + 1 || bytes.length;
  // The optional index is always parsed afresh. A complete final object
  // there can be valid without a line terminator.
  const end = index ? bytes.length : Math.max(start, bytes.lastIndexOf(10) + 1);
  return {text:bytes.toString('utf8', start, end), cursor:offset + end};
}

function readTurn(item, prev) {
  const {file, thread, id, st, binding} = item;
  if (prev?.stamp === stamp(st) && prev.binding === binding) return prev;
  return readFile(file, st, (read, size) => {
    const meta = metadata(read, size, thread);
    const info = {stamp:stamp(st), binding, ...meta};
    if (meta.child) return info;
    // Retain only normalized events and a short boundary hash, never log text.
    const boundary = pos => hash(read(Math.max(0, pos - 128), pos).toString('hex'));
    const append = prev?.binding === binding && prev.cursor > 0 && size > prev.size &&
      size - prev.cursor <= logLimit && boundary(prev.cursor) === prev.boundary;
    const {text, cursor} = lines(read, size, logLimit, append ? prev.cursor : 0);
    const feed = menu.followTurn(append ? prev.events : [], text, id, !append && size > logLimit);
    if (feed.child) return {...info, child:true};
    let events = feed.sessions[0]?.events || [];
    for (const e of events) {
      if (e.turn && !/^[a-zA-Z0-9_.:-]{1,128}$/.test(e.turn)) e.turn = hash(e.turn);
    }
    // Limit even a long-running turn. Preserve its start, final outcome and
    // most recent activity alongside the timeline used by the panel.
    const first = events[0];
    if (first?.kind === 'task_started' && first.turn)
      events = events.filter(e => !e.turn || e.turn === first.turn);
    if (events.length > 512) {
      const keep = new Set([0, events.findLastIndex(e => e.kind === 'item_completed'),
        events.findIndex(e => e.kind === 'task_complete' || e.kind === 'turn_aborted')]);
      const tail = events.length - 509;
      info.events = events.filter((_, i) => i >= tail || keep.has(i));
    } else info.events = events;
    return {...info, cursor, size, boundary:boundary(cursor), incomplete:!!feed.note && (events.length > 0 || size > logLimit)};
  });
}

function createReader() {
  let turns = new Map(), issued = new Map(), index;
  function scan({env=process.env, now=Date.now(), titles=true} = {}) {
    const sessions = [], routes = new Map(), next = new Map();
    let hidden = new Set(), note = '';
    try {
      const home = homeFor(env);
      const found = discover(home, now);
      hidden = found.hidden;
      for (const row of found.files.values()) {
        try {
          const turn = readTurn(row, turns.get(row.id));
          next.set(row.id, turn);
          if (turn.child) { hidden.add(row.id); continue; }
          if (turn.incomplete) note = 'partial';
          if (!turn.events.length) continue;
          sessions.push({id:row.id, source:'codex', name:'Codex · ' + row.id.slice(6,14), events:turn.events});
          if (turn.desktop && row.st.ino !== 0n) routes.set(row.id, row.binding);
        } catch { note = 'partial'; }
      }
      if (titles && sessions.length) {
        const file = path.join(home, 'session_index.jsonl');
        const st = stat(file);
        if (regular(st) && st.size) {
          const ids = new Set(sessions.map(s => found.files.get(s.id).thread));
          const key = JSON.stringify([file, stamp(st), ...ids]);
          if (index?.key !== key) {
            const names = readFile(file, st, (read, size) =>
              menu.threadTitles(lines(read, size, indexLimit, 0, true).text, ids));
            index = {key, names};
          }
          for (const s of sessions) s.name = index.names.get(found.files.get(s.id).thread) || s.name;
        } else index = undefined;
      } else index = undefined;
    } catch { index = undefined; note = 'partial'; }
    turns = next;
    issued = new Map(routes);
    return {sessions, hidden, routes, note};
  }

  function resolve(id, binding, {env=process.env, now=Date.now()} = {}) {
    if (!binding || issued.get(id) !== binding) return null;
    try {
      // Never trust cached click targets. Require the same unique file and
      // the same Desktop origin, and reconstruct the URI from the UUID alone.
      const item = discover(homeFor(env), now).files.get(id);
      if (!item || item.binding !== binding) return null;
      const meta = readFile(item.file, item.st, (read, size) => metadata(read, size, item.thread));
      if (meta.child || !meta.desktop) return null;
      return 'codex://threads/' + item.thread;
    } catch { return null; }
  }
  return {scan, resolve};
}

module.exports = {createReader};
