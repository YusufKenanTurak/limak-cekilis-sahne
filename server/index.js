'use strict';
const path = require('path');
const { loadUsers } = require('./kullanicilar');
const { createApp } = require('./uygulama');

const root = path.join(__dirname, '..');
const home = process.env.SAHNE_HOME || path.join(root, 'data');
const loaded = loadUsers(home);
const { server, identity } = createApp({
  root,
  home,
  users: loaded.users,
  dataKey: loaded.dataKey,
  publicPath: process.env.PUBLIC_PATH || '',
  retentionDays: Number(process.env.RETENTION_DAYS) || 90
});
const port = Number(process.env.PORT || process.env.HTTP_PLATFORM_PORT || 4577);
const host = process.env.HOST || '127.0.0.1';
server.listen(port, host, () => {
  process.stdout.write(identity.algorithmVersion + ' ' + identity.releaseVersion + ' ' + host + ':' + port + '\n');
});
