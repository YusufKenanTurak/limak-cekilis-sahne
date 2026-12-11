'use strict';
const path = require('path');
const { createSecrets } = require('../server/kullanicilar');

const home = path.resolve(process.argv[2] || path.join(__dirname, '..', 'data'));
const result = createSecrets(home);
if (!result.created) {
  process.stdout.write('Kullanıcılar zaten var. Parola üretilmedi. Yeni parola için: node scripts/parola-sifirla.js kullaniciadi\n');
  process.exit(0);
}
process.stdout.write('Bu parolalar bir daha gösterilmez. Güvenli bir yere yazın. Depoda tutulmaz.\n');
for (const [key, value] of Object.entries(result.passwords)) process.stdout.write(key + '=' + value + '\n');
process.stdout.write('DATA_KEY veri dosyasına yazıldı: ' + result.envFile + '\n');
