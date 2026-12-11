'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'public-draw.js'), 'utf8');
const found = source.match(/const VERSION = '([^']+)';/);
if (!found) throw Error('Algoritma sürümü public-draw.js içinden okunamadı.');
const release = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
let sourceCommit = 'dev';
try {
  sourceCommit = execSync('git rev-parse HEAD', { cwd: root, encoding: 'utf8' }).trim();
} catch { /* Henüz commit yoksa etiket dev kalır. Kurulum commit sonrası yeniden yazar. */ }
const body = {
  algorithmVersion: found[1],
  releaseVersion: release,
  sourceCommit
};
fs.writeFileSync(path.join(root, 'build-info.json'), JSON.stringify(body, null, 2) + '\n');
process.stdout.write(body.algorithmVersion + ' ' + body.releaseVersion + ' ' + body.sourceCommit + '\n');
