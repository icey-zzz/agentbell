'use strict';
// Local observer. Never print a hook decision or echo input.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { hooks, validLabel } = require('./engine.js');
const hash = value => typeof value === 'string' && value
  ? createHash('sha256').update(value).digest('hex').slice(0, 12) : '';

function project(input, ts = Date.now(), label = '') {
  const kind = input?.hook_event_name;
  const session = hash(input?.session_id);
  if (!session || !hooks.includes(kind)) return null;
  return {agentbell: 1, ts, session, kind, ...(validLabel(label) ? {label} : {}), turn: hash(input.turn_id),
    agent: hash(input.agent_id), tool: hash(input.tool_name)};
}

function main() {
  const args = process.argv.slice(2);
  const config = args[0] === '--config';
  if (config) args.shift();
  if (args.length && !(args.length === 2 && args[0] === '--label' && validLabel(args[1]))) {
    process.stderr.write('Usage: node hook.cjs [--config] [--label "project name"]\n');
    process.exitCode = 1;
    return;
  }
  if (config) {
    if (process.platform === 'win32') throw new Error('The config helper targets macOS/Linux.');
    const quote = s => "'" + s.replaceAll("'", "'\\''") + "'";
    const command = [process.execPath, __filename, ...args].map(quote).join(' ');
    const group = [{hooks:[{type:'command', command, timeout:3}]}];
    console.log(JSON.stringify({hooks:Object.fromEntries(hooks.map(k => [k,group]))}, null, 2));
    return;
  }
  try {
    const event = project(JSON.parse(fs.readFileSync(0, 'utf8')), Date.now(), args[1]);
    if (!event) return;
    const folder = path.join(os.homedir(), '.agentbell');
    fs.mkdirSync(folder, {recursive: true, mode: 0o700});
    const flags = fs.constants.O_APPEND | fs.constants.O_CREAT | fs.constants.O_WRONLY | fs.constants.O_NOFOLLOW;
    const fd = fs.openSync(path.join(folder, 'signals.jsonl'), flags, 0o600);
    try { fs.writeSync(fd, JSON.stringify(event) + '\n'); }
    finally { fs.closeSync(fd); }
  } catch {
    process.stderr.write('AgentBell could not record a signal.\n');
  }
}
if (require.main === module) main();
module.exports = {project};
