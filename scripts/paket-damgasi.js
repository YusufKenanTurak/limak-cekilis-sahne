'use strict';
// npm run build sonunda çalışır: web/raffle.bundle.js son satırına kaynak özetini yazar.
const path = require('path');
const { stampBundle, sourceFiles } = require('../server/paket');

// Yalnız derlemenin hemen ardından çalışır; elle çalıştırılıp eski bir paketi "güncel" damgalamasın.
if (process.env.npm_lifecycle_event !== 'build' && !process.argv.includes('--derlendi')) {
  process.stderr.write('Bu betik npm run build içinden çalışır. Paketi derlemek için: npm run build\n');
  process.exit(1);
}
const root = path.join(__dirname, '..');
const digest = stampBundle(root);
process.stdout.write('Sahne paketi damgalandı: ' + digest.slice(0, 12) + ' (' + sourceFiles(root).length + ' kaynak dosya)\n');
