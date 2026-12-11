'use strict';
const path = require('path');
const { randomPassword } = require('../server/parola');
const { replacePassword } = require('../server/kullanicilar');

const username = process.argv[2];
if (!username) {
  process.stderr.write('Kullanım: node scripts/parola-sifirla.js kullaniciadi\n');
  process.exit(1);
}
const home = path.resolve(process.argv[3] || path.join(__dirname, '..', 'data'));
const password = randomPassword();
replacePassword(home, username, password);
process.stdout.write(username + '=' + password + '\n');
