'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const draw = require('../public-draw');
const { payloadOf, fileHashes, publicFromHex, verifyBuffer } = require('../server/yayin');

const root = path.join(__dirname, '..');
const home = path.join(root, 'data');
const privatePath = path.join(home, 'yayin-ozel.pem');
const publicPath = path.join(root, 'yayin-acik.hex');

function rawPublic(key) {
  return key.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
}

if (process.argv.includes('--olustur')) {
  if (fs.existsSync(privatePath)) throw Error('Özel anahtar zaten var: data\\yayin-ozel.pem');
  fs.mkdirSync(home, { recursive: true });
  const pair = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(privatePath, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  fs.writeFileSync(publicPath, rawPublic(pair.publicKey) + '\n');
  process.stdout.write('Açık anahtar yazıldı. Özel anahtar data\\yayin-ozel.pem içindedir. Onu yedekleyin. Git deposuna girmez.\n');
}

if (!fs.existsSync(privatePath)) throw Error('Özel anahtar yok. Bir kez: node scripts/imzala-yayin.js --olustur');
const privateKey = crypto.createPrivateKey(fs.readFileSync(privatePath));
const publicHex = rawPublic(crypto.createPublicKey(privateKey));
const pinned = fs.readFileSync(publicPath, 'utf8').trim();
if (publicHex !== pinned) throw Error('data\\yayin-ozel.pem, depodaki yayin-acik.hex ile aynı çift değil.');
const manifest = {
  algorithmVersion: draw.VERSION,
  releaseVersion: fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim(),
  files: fileHashes(root).map(file => ({ name: file.name, sha256: file.sha256 }))
};
const payload = Buffer.from(payloadOf(manifest));
const signature = crypto.sign(null, payload, privateKey);
if (!verifyBuffer(payload, signature, publicFromHex(publicHex))) throw Error('İmza kendi açık anahtarıyla doğrulanamadı.');
fs.writeFileSync(path.join(root, 'yayin.json'), JSON.stringify(manifest, null, 2) + '\n');
fs.writeFileSync(path.join(root, 'yayin.imza'), signature.toString('hex') + '\n');
process.stdout.write('yayin.json ve yayin.imza yazıldı. ' + manifest.files.length + ' dosya.\n');
