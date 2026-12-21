'use strict';
// Kullanım: node scripts/sifirlama-parolasi.js [data klasörü]
// Parola sorulur; komut satırına yazılmaz. Otomasyon için SIFIRLAMA_PAROLASI ortam değişkeni okunur.
const path = require('path');
const readline = require('readline');
const { writeResetSecret } = require('../server/sifirlama');

const home = path.resolve(process.argv[2] || path.join(__dirname, '..', 'data'));

function ask(question) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl.question(question, answer => { rl.close(); resolve(answer); });
  });
}

async function main() {
  const password = process.env.SIFIRLAMA_PAROLASI || await ask('Sıfırlama parolası: ');
  const file = writeResetSecret(home, password.trim());
  process.stdout.write('Sıfırlama parolasının özeti yazıldı: ' + file + '\nSüreç yeniden başlatılmadan geçerlidir.\n');
}

main().catch(error => {
  process.stderr.write((error && error.message ? error.message : 'Sıfırlama parolası yazılamadı.') + '\n');
  process.exit(1);
});
