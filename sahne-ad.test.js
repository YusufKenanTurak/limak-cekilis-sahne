'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { stageName } = require('./raffle-browser');

test('çoklu çekiliş sahnesi genel adı kullanır, tek ödül hediye adında kalır', () => {
  assert.equal(stageName({
    title: 'iPhone Çekilişi',
    prize: 'iPhone 18',
    count: 3,
    slots: ['iPhone 18', 'iPhone 17', 'iPhone 16']
  }), 'iPhone Çekilişi');
  assert.equal(stageName({ title: 'iPhone Çekilişi', prize: 'iPhone 18', count: 3 }), 'iPhone Çekilişi');
  assert.equal(stageName({
    title: 'Limak Limra Hotel & Resort Çekilişi',
    prize: 'Limak Limra Hotel & Resort · 2 Gece 3 Gün',
    count: 1
  }), 'Limak Limra Hotel & Resort · 2 Gece 3 Gün');
});
