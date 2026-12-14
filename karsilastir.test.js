'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { listenerUrl, causeText } = require('./scripts/kaynak-karsilastir');

test('genel kaynak adresi yerel dinleyiciye iner', () => {
  assert.equal(listenerUrl('https://app.limak.com.tr/cekilis-sahne/api/kaynak'), 'http://127.0.0.1:4577/api/kaynak');
  assert.equal(listenerUrl('http://127.0.0.1:4577/api/kaynak'), 'http://127.0.0.1:4577/api/kaynak');
  assert.equal(listenerUrl('https://app.limak.com.tr/cekilis-sahne/'), '');
});

test('fetch hatasının asıl nedeni görünür', () => {
  const error = new TypeError('fetch failed');
  error.cause = Object.assign(new Error('connect ECONNRESET'), { code: 'ECONNRESET' });
  assert.match(causeText(error), /ECONNRESET/);
});
