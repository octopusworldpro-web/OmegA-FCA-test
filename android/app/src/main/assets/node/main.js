'use strict';

const fs = require('node:fs');
const http = require('node:http');

const statusPath = process.env.OMEGA_RUNTIME_STATUS_PATH;
if (!statusPath) {
  throw new Error('OMEGA_RUNTIME_STATUS_PATH was not provided by the Android host');
}

function hasNodeSqlite() {
  try {
    return typeof require('node:sqlite').DatabaseSync === 'function';
  } catch {
    return false;
  }
}

const status = {
  state: 'starting',
  node: process.version,
  mobile: process.versions.mobile || null,
  napi: process.versions.napi || null,
  platform: process.platform,
  arch: process.arch,
  sqlite: hasNodeSqlite(),
};

const server = http.createServer((request, response) => {
  if (request.url === '/health') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(status));
    return;
  }
  response.writeHead(404);
  response.end();
});

server.listen(0, '127.0.0.1', () => {
  status.state = 'ready';
  status.port = server.address().port;
  fs.writeFileSync(statusPath, JSON.stringify(status), { mode: 0o600 });
});
