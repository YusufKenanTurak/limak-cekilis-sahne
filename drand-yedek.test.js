'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const excel = require('./excel-list');
const draw = require('./public-draw');
const { userRecord } = require('./server/kullanicilar');
const { createApp } = require('./server/uygulama');
const { verifiedLatest, verifiedRound, RELAYS } = require('./server/drand');
const { verifyPackage } = require('./server/kanit');

function beacon(round, fill) {
  const signature = fill.repeat(48);
  return { round, signature, randomness: crypto.createHash('sha256').update(Buffer.from(signature, 'hex')).digest('hex') };
}

async function fakeBeacon(client, round) {
  if (!client.options || client.options.disableBeaconVerification !== false) throw Error('imza kontrolü kapalı');
  const body = await client.get();
  if (body.round !== round) throw Error('round');
  return { round: body.round, randomness: body.randomness };
}

function relayFetch(handler) {
  return async url => handler(String(url));
}

test('resmi röle listesi aynı quicknet zincirini taşır', () => {
  assert.deepEqual(RELAYS, [
    'https://api.drand.sh',
    'https://drand.cloudflare.com',
    'https://api2.drand.sh',
    'https://api3.drand.sh'
  ]);
  assert.equal(draw.VERSION, 'draw-algorithm-v2-public-drand');
  assert.equal(draw.CHAIN, '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971');
});

test('api.drand.sh yasak dönünce son tur ve çekiliş turu yedek röleden doğrulanır', async () => {
  const seen = [];
  const fetchImpl = relayFetch(url => {
    seen.push(url);
    if (url.startsWith('https://api.drand.sh/')) return { ok: false, status: 403, json: async () => ({}) };
    const key = url.endsWith('/latest') ? 'latest' : url.slice(url.lastIndexOf('/') + 1);
    const table = { latest: beacon(9, 'aa'), 9: beacon(9, 'aa'), 10: beacon(10, 'bb') };
    if (!table[key]) return { ok: false, json: async () => ({}) };
    return { ok: true, json: async () => table[key] };
  });
  const latest = await verifiedLatest({ fetchImpl, fetchBeacon: fakeBeacon });
  const round = await verifiedRound(10, { fetchImpl, fetchBeacon: fakeBeacon, attempts: 1, waitMs: 0 });
  assert.equal(latest.round, 9);
  assert.equal(round.round, 10);
  assert.equal(round.randomness, beacon(10, 'bb').randomness);
  assert.ok(seen.some(url => url.startsWith('https://api.drand.sh/')));
  assert.ok(seen.some(url => RELAYS.slice(1).some(relay => url.startsWith(relay + '/'))));
});

test('bozuk yedek yanıtı kabul edilmez, sonraki röle denenir', async () => {
  const fetchImpl = relayFetch(url => {
    if (url.startsWith('https://api.drand.sh/') || url.startsWith('https://drand.cloudflare.com/')) {
      return { ok: false, status: 403, json: async () => ({}) };
    }
    if (url.startsWith('https://api2.drand.sh/')) {
      return { ok: true, json: async () => ({ round: 10, randomness: 'ab'.repeat(32), signature: '11'.repeat(48) }) };
    }
    return { ok: true, json: async () => beacon(10, 'bb') };
  });
  const round = await verifiedRound(10, { fetchImpl, fetchBeacon: fakeBeacon, attempts: 1, waitMs: 0 });
  assert.equal(round.signature, 'bb'.repeat(48));
});

test('bütün röleler kapalıysa rastgelelik kaynağına ulaşılamadı denir', async () => {
  const fetchImpl = async () => ({ ok: false, status: 403, json: async () => ({}) });
  await assert.rejects(() => verifiedLatest({ fetchImpl, fetchBeacon: fakeBeacon }), /Rastgelelik kaynağına ulaşılamadı/);
  await assert.rejects(() => verifiedRound(10, { fetchImpl, fetchBeacon: fakeBeacon, attempts: 1, waitMs: 0 }), /Rastgelelik kaynağına ulaşılamadı/);
});

test('api.drand.sh kapalıyken onay, çekiliş ve doğrulama aynı turla tamamlanır', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'drand-yedek-'));
  const bytes = excel.xlsxBytes('Katılımcılar', [
    ['İsim', 'Soyisim'],
    ['Zeynep', 'Demir'],
    ['Ece', 'Yılmaz'],
    ['Mert', 'Kaya']
  ]);
  const prizes = [{ title: 'Birincilik', prize: 'iPhone', count: 1 }];
  const fetchImpl = relayFetch(url => {
    if (url.startsWith('https://api.drand.sh/')) return { ok: false, status: 403, json: async () => ({}) };
    const key = url.endsWith('/latest') ? 'latest' : url.slice(url.lastIndexOf('/') + 1);
    const table = { latest: beacon(9, 'aa'), 9: beacon(9, 'aa'), 10: beacon(10, 'bb') };
    if (!table[key]) return { ok: false, json: async () => ({}) };
    return { ok: true, json: async () => table[key] };
  });
  const { server } = createApp({
    root: __dirname,
    home,
    retentionDays: 90,
    users: [
      userRecord('operator', 'operator', 'Operatör', 'operator-test'),
      userRecord('onaylayan', 'onaylayan', 'Onaylayan', 'onay-test')
    ],
    drand: { fetchImpl, fetchBeacon: fakeBeacon, attempts: 1, waitMs: 0 }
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
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: response.status, data };
  }
  function multipart(fields) {
    const boundary = 'YedekSinir' + '0123456789abcdef';
    const chunks = [];
    for (const field of fields) {
      const file = field.filename ? '; filename="' + field.filename + '"' : '';
      chunks.push(Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="' + field.name + '"' + file + '\r\n\r\n'));
      chunks.push(typeof field.body === 'string' ? Buffer.from(field.body) : Buffer.from(field.body));
      chunks.push(Buffer.from('\r\n'));
    }
    chunks.push(Buffer.from('--' + boundary + '--\r\n'));
    return { body: Buffer.concat(chunks), type: 'multipart/form-data; boundary=' + boundary };
  }
  try {
    assert.equal((await call('POST', '/api/giris', { json: { username: 'operator', password: 'operator-test', cekilis: 'istanbul' } })).status, 200);
    const uploaded = multipart([{ name: 'dosya', filename: 'liste.xlsx', body: bytes }, { name: 'tur', body: 'liste' }]);
    assert.equal((await call('POST', '/api/excel', { raw: uploaded.body, type: uploaded.type })).status, 200);
    assert.equal((await call('POST', '/api/onaya-gonder', { json: { prizes } })).status, 200);
    await call('POST', '/api/cikis', { json: {} });
    assert.equal((await call('POST', '/api/giris', { json: { username: 'onaylayan', password: 'onay-test', cekilis: 'istanbul' } })).status, 200);
    const approved = await call('POST', '/api/onayla', { json: {} });
    assert.equal(approved.status, 200, JSON.stringify(approved.data));
    assert.equal(approved.data.announcedRound, 9);
    await call('POST', '/api/cikis', { json: {} });
    assert.equal((await call('POST', '/api/giris', { json: { username: 'operator', password: 'operator-test', cekilis: 'istanbul' } })).status, 200);
    const drawn = await call('POST', '/api/cekilis', { json: {} });
    assert.equal(drawn.status, 200, JSON.stringify(drawn.data));
    assert.equal(drawn.data.session.record.round, 10);
    assert.equal(drawn.data.session.record.algorithm, draw.VERSION);
    const proof = await call('GET', '/api/sonuc');
    assert.equal(proof.status, 200);
    assert.equal(proof.data.announcedRound, 9);
    assert.equal(proof.data.round, 10);
    assert.equal(proof.data.provider, draw.CHAIN);
    const report = await verifyPackage({
      excelBytes: bytes,
      result: proof.data,
      drand: { fetchImpl, fetchBeacon: fakeBeacon, attempts: 1, waitMs: 0 }
    });
    assert.equal(report.ok, true, report.lines.join('\n'));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
