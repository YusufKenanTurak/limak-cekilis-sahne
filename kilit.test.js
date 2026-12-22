'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const excel = require('./excel-list');
const { userRecord } = require('./server/kullanicilar');
const { createApp } = require('./server/uygulama');
const { emptyState } = require('./server/depo');
const toren = require('./server/toren');

const prizes = [
  { title: 'Birincilik', prize: 'iPhone Duo', count: 1 },
  { title: 'İkincilik', prize: 'iPad Air', count: 2, slots: ['iPad Air', 'AirPods Pro'] },
  { title: 'Üçüncülük', prize: 'Hoparlör', count: 1 }
];

function workbook() {
  return excel.xlsxBytes('Katılımcılar', [
    ['İsim', 'Soyisim'],
    ['Zeynep', 'Demir'],
    ['Ece', 'Yılmaz'],
    ['Mert', 'Kaya']
  ]);
}

function multipart(fields) {
  const boundary = 'KilitSinir' + '0123456789abcdef';
  const chunks = [];
  for (const field of fields) {
    const file = field.filename ? '; filename="' + field.filename + '"' : '';
    chunks.push(Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="' + field.name + '"' + file + '\r\n\r\n'));
    const raw = typeof field.body === 'string' ? Buffer.from(field.body) : Buffer.from(field.body);
    chunks.push(raw);
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from('--' + boundary + '--\r\n'));
  return { body: Buffer.concat(chunks), type: 'multipart/form-data; boundary=' + boundary };
}

function beacon(round, fill) {
  const signature = fill.repeat(48);
  return { round, signature, randomness: crypto.createHash('sha256').update(Buffer.from(signature, 'hex')).digest('hex') };
}

async function fakeFetch(url) {
  const table = { latest: beacon(9, 'aa'), 9: beacon(9, 'aa'), 10: beacon(10, 'bb') };
  const key = url.endsWith('/latest') ? 'latest' : url.slice(url.lastIndexOf('/') + 1);
  if (!table[key]) return { ok: false, json: async () => ({}) };
  return { ok: true, json: async () => table[key] };
}

async function fakeBeacon(client, round) {
  const body = await client.get();
  if (body.round !== round) throw Error('round');
  return { round: body.round, randomness: body.randomness };
}

test('ödülden az kişi varken kilit kapanır, kayıt taslak kalır', async () => {
  const { server } = createApp({
    root: __dirname,
    users: [
      userRecord('yonetici', 'yonetici', 'Yönetici', 'yonetici-test'),
      userRecord('onaylayan', 'onaylayan', 'Onaylayan', 'onay-test')
    ],
    drand: { fetchImpl: fakeFetch, fetchBeacon: fakeBeacon, attempts: 1, waitMs: 0 }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  let cookie = '';
  async function call(method, route, options) {
    const headers = { 'X-Cekilis': '1', ...(cookie ? { Cookie: cookie } : {}) };
    let body;
    if (options && options.json) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.json);
    } else if (options && options.raw) {
      headers['Content-Type'] = options.type;
      body = options.raw;
    }
    const response = await fetch(base + route, { method, headers, body });
    const set = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : [];
    for (const item of set) {
      const pair = item.split(';')[0];
      if (pair.startsWith('sahneOturum=')) cookie = pair.endsWith('=') ? '' : pair;
    }
    return { status: response.status, data: await response.json().catch(() => ({})) };
  }
  try {
    assert.equal((await call('POST', '/api/giris', { json: { username: 'yonetici', password: 'yonetici-test' } })).status, 200);
    const file = multipart([{ name: 'dosya', filename: 'liste.xlsx', body: workbook() }, { name: 'tur', body: 'liste' }]);
    assert.equal((await call('POST', '/api/excel', { raw: file.body, type: file.type })).status, 200);
    assert.equal((await call('POST', '/api/oduller', { json: { prizes } })).status, 200);
    const ready = await call('GET', '/api/hazirlik');
    assert.equal(ready.data.count, 3);
    assert.equal(ready.data.canSubmitLock, false);
    const locked = await call('POST', '/api/onaya-gonder', { json: { prizes } });
    assert.equal(locked.status, 409, JSON.stringify(locked.data));
    assert.equal(locked.data.error, 'Katılımcı sayısı kazanan sayısından az.');
    const after = await call('GET', '/api/hazirlik');
    assert.equal(after.data.status, 'taslak');
    assert.equal(after.data.canSubmitLock, false);
    await call('POST', '/api/cikis', { json: {} });
    cookie = '';
    assert.equal((await call('POST', '/api/giris', { json: { username: 'onaylayan', password: 'onay-test' } })).status, 200);
    assert.equal((await call('POST', '/api/onayla', { json: {} })).status, 409);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('önceden kilitlenmiş yetersiz kayıt çekilişte 500 yerine gerçek hatayı verir', async () => {
  const ceremony = {
    status: 'kilitli',
    excel: { sha256: 'aa' },
    people: [
      { firstName: 'Zeynep', lastName: 'Demir', name: 'Zeynep Demir' },
      { firstName: 'Ece', lastName: 'Yılmaz', name: 'Ece Yılmaz' },
      { firstName: 'Mert', lastName: 'Kaya', name: 'Mert Kaya' }
    ],
    excluded: [],
    prizes,
    listHash: 'liste',
    announcedRound: 9,
    approvedBy: 'onaylayan',
    uploadedBy: 'yonetici',
    lockedBy: 'yonetici',
    denetim: [{ tur: 'onay' }]
  };
  const state = { ...emptyState(90), ceremony };
  await assert.rejects(
    () => toren.approve({ ...emptyState(90), ceremony: { ...ceremony, status: 'onay_bekliyor' } }, { role: 'onaylayan', username: 'onaylayan' }, async () => {
      throw Error('drand çağrılmamalı');
    }),
    error => error.status === 409 && error.message === 'Katılımcı sayısı kazanan sayısından az.'
  );
  await assert.rejects(
    () => toren.draw(state, { role: 'yonetici', username: 'yonetici' }, async () => {
      throw Error('drand çağrılmamalı');
    }, {}, {}),
    error => error.status === 409 && error.message === 'Katılımcı sayısı kazanan sayısından az.'
  );
  assert.equal(state.ceremony.status, 'kilitli');
});
