'use strict';
const path = require('path');
const { loadUsers } = require('./kullanicilar');
const { createApp } = require('./uygulama');
const { openPool, openDbStore } = require('./veritabani');
const { deploymentEvent } = require('./yayin');

const root = path.join(__dirname, '..');
const home = process.env.SAHNE_HOME || path.join(root, 'data');

async function main() {
  const pool = openPool(home);
  try {
    const users = await loadUsers(pool);
    const store = await openDbStore(pool, Number(process.env.RETENTION_DAYS) || 90);
    const { server, identity, store: appStore } = createApp({
      root,
      home,
      users,
      store,
      publicPath: process.env.PUBLIC_PATH || '',
      retentionDays: Number(process.env.RETENTION_DAYS) || 90
    });
    if (appStore.appendAudit) {
      try { await appStore.appendAudit([deploymentEvent(identity)]); }
      catch { process.stderr.write('Dağıtım kaydı yazılamadı.\n'); }
    }
    const port = Number(process.env.PORT || process.env.HTTP_PLATFORM_PORT || 4577);
    const host = process.env.HOST || '127.0.0.1';
    server.listen(port, host, () => {
      process.stdout.write(identity.algorithmVersion + ' ' + identity.releaseVersion + ' ' + host + ':' + port + '\n');
    });
  } catch (error) {
    await pool.end().catch(() => {});
    throw error;
  }
}

main().catch(error => {
  process.stderr.write((error && error.message ? error.message : 'Veritabanı bağlantısı kurulamadı.') + '\n');
  process.exit(1);
});
