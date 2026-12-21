'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const excel = require('./excel-list');
const { varsayilanOduller } = require('./cekilisler');
const { userRecord } = require('./server/kullanicilar');
const { createApp } = require('./server/uygulama');
const { memoryStore } = require('./server/depo');
const draw = require('./public-draw');
const toren = require('./server/toren');

function beacon(round, fill) {
  const signature = fill.repeat(48);
  return { round, signature, randomness: crypto.createHash('sha256').update(Buffer.from(signature, 'hex')).digest('hex') };
}
async function fakeFetch(url) {
  const table = { latest: beacon(9, 'aa'), 9: beacon(9, 'aa'), 10: beacon(10, 'bb') };
  const key = url.endsWith('/latest') ? 'latest' : url.slice(url.lastIndexOf('/') + 1);
  return table[key] ? { ok: true, json: async () => table[key] } : { ok: false, json: async () => ({}) };
}
async function fakeBeacon(client, round) {
  const body = await client.get();
  if (body.round !== round) throw Error('round');
  return { round: body.round, randomness: body.randomness };
}
function multipart(bytes) {
  const boundary = 'KayitSil0123456789';
  const body = Buffer.concat([
    Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="dosya"; filename="liste.xlsx"\r\n\r\n'), bytes,
    Buffer.from('\r\n--' + boundary + '\r\nContent-Disposition: form-data; name="tur"\r\n\r\nliste\r\n--' + boundary + '--\r\n')
  ]);
  return { body, type: 'multipart/form-data; boundary=' + boundary };
}
function audited() {
  const store = memoryStore(90);
  store.events = [];
  store.appendAudit = async batch => { store.events.push(...batch); };
  return store;
}

async function start() {
  const stores = { istanbul: audited(), ankara: audited() };
  const { server } = createApp({
    root: __dirname,
    stores,
    users: ['yonetici', 'operator', 'onaylayan', 'izleyici'].map(name => userRecord(name, name, name, name + '-test')),
    drand: { fetchImpl: fakeFetch, fetchBeacon: fakeBeacon, attempts: 1, waitMs: 0 }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const client = () => {
    let cookie = '';
    return async (method, route, options) => {
      const headers = { 'X-Cekilis': '1', ...(cookie ? { Cookie: cookie } : {}) };
      let body;
      if (options && options.json) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(options.json); }
      else if (options && options.raw) { headers['Content-Type'] = options.type; body = options.raw; }
      const response = await fetch(base + route, { method, headers, body });
      for (const item of response.headers.getSetCookie()) {
        const pair = item.split(';')[0];
        if (pair.startsWith('sahneOturum=')) cookie = pair;
      }
      return { status: response.status, data: await response.json().catch(() => ({})) };
    };
  };
  async function as(username, cekilis) {
    const call = client();
    const result = await call('POST', '/api/giris', { json: { username, password: username + '-test', cekilis } });
    assert.equal(result.status, 200);
    return call;
  }
  async function drawn(cekilis, size) {
    const names = Array.from({ length: size || 20 }, (_, index) => ['Kişi' + index, cekilis]);
    const form = multipart(excel.xlsxBytes('K', [['İsim', 'Soyisim']].concat(names)));
    const operator = await as('operator', cekilis);
    assert.equal((await operator('POST', '/api/excel', { raw: form.body, type: form.type })).status, 200);
    assert.equal((await operator('POST', '/api/onaya-gonder', { json: { prizes: varsayilanOduller(cekilis) } })).status, 200);
    assert.equal((await (await as('onaylayan', cekilis))('POST', '/api/onayla', { json: {} })).status, 200);
    assert.equal((await operator('POST', '/api/cekilis', { json: {} })).status, 200);
  }
  return { server, stores, as, drawn };
}


test('yedek talihli: gelmeyen kazananın yerine, kalan havuzdan, yeni drand turuyla ve olay kaydıyla', async () => {
  const { server, stores, as, drawn } = await start();
  try {
    await drawn('ankara');
    await drawn('istanbul');
    const operator = await as('operator', 'ankara');
    const before = (await operator('GET', '/api/sonuc')).data;
    const view = (await operator('GET', '/api/oturum')).data;
    const first = view.session.results[0].winners[0];
    const winners = new Set(view.session.results.flatMap(prize => prize.winners.map(winner => winner.name)));
    assert.equal(view.session.yedekler.length, 0);

    const done = await operator('POST', '/api/yedek', { json: { prize: 0, yerine: first.label } });
    assert.equal(done.status, 200, JSON.stringify(done.data));
    const entry = done.data.session.yedekler[0];
    assert.equal(entry.prize, 0);
    assert.equal(entry.yerine, first.label);
    assert.equal(entry.odul, first.prize);
    assert.equal(entry.by, 'operator');
    assert.equal(entry.round, 10);
    assert.equal(winners.has(entry.yedek.name), false, 'yedek, asıl kazananlardan biri olamaz');
    assert.ok(view.session.pool.some(person => person.name === entry.yedek.name));
    assert.equal(entry.havuz, view.session.pool.length - winners.size);

    // Aynı tur ve aynı küçültülmüş havuzla imzalı algoritma aynı kişiyi verir: dışarıdan doğrulanabilir.
    const pool = view.session.pool.filter(person => !winners.has(person.name)).map(person => ({ name: person.name }));
    const record = await draw.prepare(pool, [{ title: 'Yedek talihli · ' + view.session.results[0].title, prize: first.prize, count: 1 }], beacon(10, 'bb'));
    assert.equal(record.listHash, entry.listHash);
    assert.equal((await draw.winnersFromBeacon(record, beacon(10, 'bb')))[0].winners[0].label, entry.yedek.label);

    // Olay tablosuna (denetim zinciri) yazılır; asıl sonuç dosyası değişmez ve doğrulanmaya devam eder.
    const event = stores.ankara.events.find(item => item.tur === 'yedek');
    assert.equal(event.govde.yerine, first.label);
    assert.equal(event.govde.yedek.label, entry.yedek.label);
    assert.equal(event.onceki, stores.ankara.events.filter(item => item.tur !== 'giris' && item.tur !== 'giris_red').slice(-2)[0].ozet);
    assert.deepEqual((await operator('GET', '/api/sonuc')).data, before);
    assert.equal(stores.ankara.read().ceremony.yedekler.length, 1);
    assert.equal(stores.istanbul.events.some(item => item.tur === 'yedek'), false);
    assert.equal(stores.istanbul.read().ceremony.yedekler, undefined);

    // Yedek de gelmezse onun yerine yeniden çekilir; artık asıl kazanan için çekilemez.
    assert.equal((await operator('POST', '/api/yedek', { json: { prize: 0, yerine: first.label } })).status, 409);
    const second = await operator('POST', '/api/yedek', { json: { prize: 0, yerine: entry.yedek.label } });
    assert.equal(second.status, 200, JSON.stringify(second.data));
    const next = second.data.session.yedekler[1];
    assert.equal(next.yerine, entry.yedek.label);
    assert.notEqual(next.yedek.name, entry.yedek.name);
    assert.equal(winners.has(next.yedek.name), false);
    assert.deepEqual(toren.holdersOf(stores.ankara.read().ceremony, 0).map(holder => holder.label), [next.yedek.label]);

    // Sıradaki çekilişe geçildikten sonra da önceki ödüle yedek çekilebilir.
    const other = view.session.results[5].winners[0];
    assert.equal((await operator('POST', '/api/yedek', { json: { prize: 5, yerine: other.label } })).status, 200);
    assert.equal(stores.ankara.read().ceremony.yedekler.length, 3);

    // İzleyici sahnede yedekleri görür, çekemez. Onaylayan da çekemez.
    const viewer = await as('izleyici', 'ankara');
    assert.equal((await viewer('GET', '/api/oturum')).data.session.yedekler.length, 3);
    assert.equal((await viewer('POST', '/api/yedek', { json: { prize: 1, yerine: view.session.results[1].winners[0].label } })).status, 403);
    assert.equal((await (await as('onaylayan', 'ankara'))('POST', '/api/yedek', { json: { prize: 1, yerine: view.session.results[1].winners[0].label } })).status, 403);
    assert.equal((await operator('POST', '/api/yedek', { json: { prize: 99, yerine: 'x' } })).status, 400);
    assert.equal((await operator('POST', '/api/yedek', { json: { prize: 1, yerine: 'Olmayan Kişi' } })).status, 409);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('yedek talihli için kimse kalmadıysa çekilmez; çekiliş yokken çekilmez', async () => {
  const { server, as, drawn } = await start();
  try {
    const operator = await as('operator', 'ankara');
    assert.equal((await operator('POST', '/api/yedek', { json: { prize: 0, yerine: 'x' } })).status, 409);
    await drawn('ankara', 14);
    const view = (await operator('GET', '/api/oturum')).data;
    const result = await operator('POST', '/api/yedek', { json: { prize: 0, yerine: view.session.results[0].winners[0].label } });
    assert.equal(result.status, 409);
    assert.match(result.data.error, /kalmadı/);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('ekranda yedek talihli düğmeleri, onay penceresi ve kayıtlı Excel', () => {
  const html = fs.readFileSync('web/index.html', 'utf8');
  assert.match(html, /<button class="go yd" id="yedek" type="button" hidden>YEDEK TALİHLİ<\/button><button class="go" id="go" type="button">/);
  assert.match(html, /<div class="sifirla" id="yedekBox" hidden role="dialog" aria-modal="true" aria-labelledby="yedekTitle">/);
  const source = fs.readFileSync('raffle-browser.js', 'utf8');
  assert.match(source, /spare\.id = 'celYedek'/);
  assert.match(source, /row\.append\(spare, next\);/);
  assert.match(source, /api\('\/api\/yedek', \{ method: 'POST', body: JSON\.stringify\(\{ prize: index, yerine \}\) \}\)/);
  // Yedek çekilince ekrandaki açılış durumu bozulmaz; yalnız yedek listesi alınır.
  assert.match(source, /if \(state\.session\) session\.yedekler = state\.session\.yedekler \|\| \[\];/);
  assert.match(source, /names = reservePool\(before\)\.map\(labelOf\);/);
  assert.match(source, /if \(!\$\('prep'\)\.hidden \|\| !\$\('yedekBox'\)\.hidden \|\| reserving\) return;/);
  assert.match(source, /\['Çekiliş', 'Ödül', 'İsim', 'Durum'\]/);
  assert.match(source, /spare\.hidden = busy \|\| sel >= 0 \|\| !canReserve\(cur\);/);
  // Makara durmadan yedeğin adı kartta veya şeritte görünmez; dönerken sıradaki çekiliş düğmesi kapalı.
  assert.match(source, /entry\.prize === index && entry !== pendingReserve/);
  assert.match(source, /\$\('label'\)\.textContent = 'Yedek talihli';\s*pendingReserve = null;/);
  assert.match(source, /button\.hidden = reserving;/);
});
