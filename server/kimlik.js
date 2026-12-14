'use strict';
const fs = require('fs');
const path = require('path');
const draw = require('../public-draw');
const { signedRelease } = require('./yayin');

function readIdentity(root) {
  const release = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
  const buildPath = path.join(root, 'build-info.json');
  if (!fs.existsSync(buildPath)) throw Error('build-info.json yok. Önce node scripts/yaz-kimlik.js çalıştırın.');
  const build = JSON.parse(fs.readFileSync(buildPath, 'utf8'));
  if (build.algorithmVersion !== draw.VERSION) throw Error('Yapı etiketi ile çalışan algoritma aynı değil.');
  if (build.releaseVersion !== release) throw Error('Sürüm etiketi ile VERSION dosyası aynı değil.');
  const signed = signedRelease(root);
  return {
    algorithmVersion: draw.VERSION,
    releaseVersion: release,
    sourceCommit: build.sourceCommit,
    provider: draw.CHAIN,
    release: signed
  };
}

module.exports = { readIdentity };
