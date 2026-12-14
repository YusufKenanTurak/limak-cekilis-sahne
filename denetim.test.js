'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { appendEvent, auditError, proofSha256 } = require('./server/denetim');

function sample() {
  let chain = appendEvent([], 'kilit', {
    excelSha256: 'aa', listHash: 'bb', exclusionSha256: null, uploadedBy: 'operator', lockedBy: 'operator'
  }, 10);
  chain = appendEvent(chain, 'onay', {
    excelSha256: 'aa', listHash: 'bb', exclusionSha256: null, announcedRound: 9, approvedBy: 'onaylayan', uploadedBy: 'operator', lockedBy: 'operator'
  }, 20);
  chain = appendEvent(chain, 'cekilis', {
    excelSha256: 'aa', listHash: 'bb', announcedRound: 9, round: 10, randomness: 'ab', signature: 'cd', drawnBy: 'operator', approvedBy: 'onaylayan'
  }, 30);
  const proof = {
    excelSha256: 'aa', listHash: 'bb', exclusionSha256: null, announcedRound: 9, round: 10, randomness: 'ab', signature: 'cd', denetim: chain
  };
  chain = appendEvent(chain, 'yayin', { proofSha256: proofSha256(proof) }, 30);
  proof.denetim = chain;
  return proof;
}

test('denetim zinciri bozulunca sonucu kabul etmez', () => {
  const proof = sample();
  assert.equal(auditError(proof), '');
  proof.denetim[1].govde.excelSha256 = 'ff';
  assert.match(auditError(proof), /değiştirilmiş/);
});

test('onaylayan çekilişi başlatmışsa kayıt reddedilir', () => {
  let chain = appendEvent([], 'kilit', {
    excelSha256: 'aa', listHash: 'bb', exclusionSha256: null, uploadedBy: 'operator', lockedBy: 'operator'
  }, 10);
  chain = appendEvent(chain, 'onay', {
    excelSha256: 'aa', listHash: 'bb', exclusionSha256: null, announcedRound: 9, approvedBy: 'onaylayan', uploadedBy: 'operator', lockedBy: 'operator'
  }, 20);
  chain = appendEvent(chain, 'cekilis', {
    excelSha256: 'aa', listHash: 'bb', announcedRound: 9, round: 10, randomness: 'ab', signature: 'cd', drawnBy: 'onaylayan', approvedBy: 'onaylayan'
  }, 30);
  const proof = {
    excelSha256: 'aa', listHash: 'bb', exclusionSha256: null, announcedRound: 9, round: 10, randomness: 'ab', signature: 'cd', denetim: chain
  };
  chain = appendEvent(chain, 'yayin', { proofSha256: proofSha256(proof) }, 30);
  proof.denetim = chain;
  assert.match(auditError(proof), /başlatmış/);
});

test('çözülen kilidin eski onayı yeni çekilişi bağlamaz', () => {
  let chain = appendEvent([], 'kilit', {
    excelSha256: 'aa', listHash: 'bb', exclusionSha256: null, uploadedBy: 'operator', lockedBy: 'operator'
  }, 10);
  chain = appendEvent(chain, 'onay', {
    excelSha256: 'aa', listHash: 'bb', exclusionSha256: null, announcedRound: 9, approvedBy: 'onaylayan', uploadedBy: 'operator', lockedBy: 'operator'
  }, 20);
  chain = appendEvent(chain, 'cozum', { by: 'onaylayan' }, 25);
  const proof = { excelSha256: 'aa', listHash: 'bb', exclusionSha256: null, announcedRound: 9, round: 10, randomness: 'ab', signature: 'cd', denetim: chain };
  assert.match(auditError(proof), /bir arada değil/);
});
