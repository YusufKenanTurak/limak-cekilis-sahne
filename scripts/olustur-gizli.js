'use strict';
const path = require('path');
const { ACCOUNTS, createSecrets } = require('../server/kullanicilar');
const { openPool } = require('../server/veritabani');

const home = path.resolve(process.argv[2] || path.join(__dirname, '..', 'data'));

async function main() {
  const pool = openPool(home);
  try {
    const result = await createSecrets(pool, home);
    if (result.imported) {
      process.stdout.write('Dosyadaki kullanıcılar veritabanına alındı. Daha önce yazdırılan parolalar geçerlidir.\n');
      return;
    }
    if (!result.created) {
      process.stdout.write('Kullanıcılar zaten var. Parola üretilmedi. Yeni parola için: node scripts/parola-sifirla.js kullaniciadi\n');
      return;
    }
    process.stdout.write('Bu parolalar bir daha gösterilmez. Güvenli bir yere yazın. Veritabanında yalnız scrypt özeti durur.\n');
    process.stdout.write('Kullanıcı adı soldaki küçük harfli addır.\n');
    for (const [key, value] of Object.entries(result.passwords)) {
      const account = ACCOUNTS.find(row => row[0] === key);
      process.stdout.write((account ? account[1] : key) + '=' + value + '\n');
    }
  } finally {
    await pool.end();
  }
}

main().catch(error => {
  process.stderr.write((error && error.message ? error.message : 'Kullanıcılar yazılamadı.') + '\n');
  process.exit(1);
});
