'use strict';

// Hook entry point. Never print a decision, the input, a path or an exception.
const {record} = require('./hooks.cjs');
const fs = require('node:fs');
try {
  const chunks = [], buf = Buffer.alloc(65536);
  let n, total=0;
  while ((n=fs.readSync(0,buf,0,buf.length,null))>0) {
    total+=n;
    if (total<=4*1024*1024) chunks.push(Buffer.from(buf.subarray(0,n)));
  }
  if (total>4*1024*1024) throw Error();
  record(process.argv[2],JSON.parse(Buffer.concat(chunks).toString('utf8')));
} catch { process.stderr.write('AgentBell could not record a signal.\n'); }
