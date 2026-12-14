'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const path = require('path');
const draw = require('./public-draw');
const { payloadOf, publicFromHex, verifyBuffer, signedRelease } = require('./server/yayin');

test('yayın imzası bu klasördeki dosyalarla doğrulanır', () => {
  const release = signedRelease(path.join(__dirname));
  assert.equal(release.manifest.algorithmVersion, draw.VERSION);
  assert.equal(release.publicKey.length, 64);
});

test('bozuk yayın imzası reddedilir', () => {
  const pair = crypto.generateKeyPairSync('ed25519');
  const payload = Buffer.from(payloadOf({ algorithmVersion: 'a', releaseVersion: 'b', files: [{ name: 'c.js', sha256: 'd' }] }));
  const signature = crypto.sign(null, payload, pair.privateKey);
  const raw = pair.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
  assert.equal(verifyBuffer(payload, signature, publicFromHex(raw)), true);
  signature[0] ^= 1;
  assert.equal(verifyBuffer(payload, signature, publicFromHex(raw)), false);
});
