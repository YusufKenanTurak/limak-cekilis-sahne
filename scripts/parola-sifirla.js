'use strict';
const path = require('path');
const { randomPassword } = require('../server/parola');
const { replacePassword } = require('../server/kullanicilar');
const { openPool } = require('../server/veritabani');

const username = process.argv[2];
if (!username) {
  process.stderr.write('Kullanım: node scripts/parola-sifirla.js kullaniciadi\n');
  process.exit(1);
}
const home = path.resolve(process.argv[3] || path.join(__dirname, '..', 'data'));
const password = randomPassword();

async function main() {
  const pool = openPool(home);
  try {
    await replacePassword(pool, username, password);
    process.stdout.write(username + '=' + password + '\n');
  } finally {
    await pool.end();
  }
}

main().catch(error => {
  process.stderr.write((error && error.message ? error.message : 'Parola değişmedi.') + '\n');
  process.exit(1);
});
