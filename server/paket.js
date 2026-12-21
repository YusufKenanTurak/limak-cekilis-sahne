'use strict';
// Sahne paketi (web/raffle.bundle.js) kaynaktan derlenir ve depoya girmez. git pull sonrası
// npm run build unutulursa yeni index.html eski paketle açılır ve ekran bozulur. Bunu önlemek için
// derleme, paketin son satırına kaynak dosyaların özetini yazar; sunucu her sayfa açılışında
// bu özeti diskteki kaynakla karşılaştırır.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ENTRY = 'raffle-browser.js';
const BUNDLE = path.join('web', 'raffle.bundle.js');
const MARK = '/*sahne-kaynak:';

// Paketin içine giren yerel dosyalar: girişten başlayıp require('./...') ile bulunur.
function sourceFiles(root) {
  const seen = [];
  const visit = rel => {
    const name = rel.endsWith('.js') ? rel : rel + '.js';
    if (seen.includes(name)) return;
    const full = path.join(root, name);
    if (!fs.existsSync(full)) return;
    seen.push(name);
    const text = fs.readFileSync(full, 'utf8');
    for (const match of text.matchAll(/require\(\s*'\.\/([^']+)'\s*\)/g)) visit(path.posix.join(path.posix.dirname(name), match[1]));
  };
  visit(ENTRY);
  return seen.sort();
}

// Satır sonları Windows ve Linux'ta farklı olabilir; özet içeriğe bakar.
function sourceDigest(root) {
  const hash = crypto.createHash('sha256');
  for (const name of sourceFiles(root)) {
    hash.update(name + '\n');
    hash.update(fs.readFileSync(path.join(root, name), 'utf8').replace(/\r\n/g, '\n'));
    hash.update('\n');
  }
  return hash.digest('hex');
}

function stampBundle(root) {
  const file = path.join(root, BUNDLE);
  const text = fs.readFileSync(file, 'utf8');
  const kept = text.split('\n').filter(line => !line.startsWith(MARK)).join('\n').replace(/\n*$/, '\n');
  const digest = sourceDigest(root);
  fs.writeFileSync(file, kept + MARK + digest + '*/\n');
  return digest;
}

function bundleState(root) {
  const expected = sourceDigest(root);
  let found = null;
  try {
    const text = fs.readFileSync(path.join(root, BUNDLE), 'utf8');
    const at = text.lastIndexOf(MARK);
    if (at >= 0) found = text.slice(at + MARK.length, at + MARK.length + 64);
  } catch { /* Paket yok: derlenmemiş. */ }
  return { current: found === expected, expected, found };
}

module.exports = { ENTRY, BUNDLE, MARK, sourceFiles, sourceDigest, stampBundle, bundleState };
