'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { signedRelease } = require('../server/yayin');

function value(name) {
  const index = process.argv.indexOf(name);
  return index > 0 ? process.argv[index + 1] : '';
}

function sameFiles(left, right) {
  const a = left.map(file => file.name + ' ' + file.sha256).sort().join('\n');
  const b = right.map(file => file.name + ' ' + file.sha256).sort().join('\n');
  return a === b;
}

async function main() {
  const root = path.join(__dirname, '..');
  const release = signedRelease(root);
  process.stdout.write('Yerel imza doğrulandı. ' + release.manifest.files.length + ' dosya.\n');
  let head = '';
  try { head = execSync('git rev-parse HEAD', { cwd: root, encoding: 'utf8' }).trim(); }
  catch { head = ''; }
  const buildPath = path.join(root, 'build-info.json');
  const build = fs.existsSync(buildPath) ? JSON.parse(fs.readFileSync(buildPath, 'utf8')) : {};
  if (head && build.sourceCommit && build.sourceCommit !== head) {
    throw Error('build-info.json kaydı ' + build.sourceCommit + '. Çalışan git kaydı ' + head + '. node scripts/yaz-kimlik.js çalıştırın.');
  }
  const url = value('--url');
  if (!url) {
    process.stdout.write('Canlı karşılaştırma için: node scripts/kaynak-karsilastir.js --url https://app.limak.com.tr/cekilis-sahne/api/kaynak\n');
    return;
  }
  const response = await fetch(url);
  if (!response.ok) throw Error('Canlı kaynak alınamadı: ' + response.status);
  const live = await response.json();
  if (!live.releaseSigned || !sameFiles(live.files || [], release.manifest.files)) {
    throw Error('Canlı dosya özetleri bu imzalı sürümle aynı değil.');
  }
  if (live.publicKey !== release.publicKey || live.signature !== release.signature) {
    throw Error('Canlı yayın imzası bu klasördeki imza değil.');
  }
  process.stdout.write('Canlı özetler ve imza bu klasörle aynı.\n');
  process.stdout.write('Canlı kayıt: ' + (live.sourceCommit || '') + '\n');
  process.stdout.write('Yerel kayıt: ' + (head || build.sourceCommit || '') + '\n');
  if (head && live.sourceCommit !== head) {
    throw Error('Canlı süreç başka bir git kaydından açılmış. O kayıtla yaz-kimlik ve yeniden başlatma gerekir.');
  }
}

main().catch(error => {
  process.stderr.write((error && error.message ? error.message : 'Karşılaştırma tamamlanamadı.') + '\n');
  process.exit(1);
});
