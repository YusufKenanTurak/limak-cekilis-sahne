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
const browser = require('./raffle-browser');
const { emptyState } = require('./server/depo');
const { openDbStores } = require('./server/veritabani');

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

async function start(extra) {
  const stores = (extra && extra.stores) || { istanbul: audited(), ankara: audited() };
  const { server } = createApp({
    root: __dirname,
    stores,
    home: extra && extra.home,
    users: ['yonetici', 'operator', 'onaylayan', 'izleyici'].map(name => userRecord(name, name, name, name + '-test')),
    drand: (extra && extra.drand) || { fetchImpl: fakeFetch, fetchBeacon: fakeBeacon, attempts: 1, waitMs: 0 }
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
  assert.match(source, /function reservesOf\(index\) \{ return reservesFor\(session, index, pendingReserve\); \}/);
  assert.match(source, /\$\('label'\)\.textContent = 'Yedek talihli';\s*pendingReserve = null;/);
  assert.match(source, /button\.hidden = reserving;/);
});

test('ekran ve sunucu yedek havuzunu ve ödül sahiplerini aynı hesaplar', async () => {
  const { server, stores, as, drawn } = await start();
  try {
    await drawn('ankara');
    const operator = await as('operator', 'ankara');
    const first = (await operator('GET', '/api/oturum')).data.session;
    await operator('POST', '/api/yedek', { json: { prize: 2, yerine: first.results[2].winners[0].label } });
    const view = (await operator('GET', '/api/oturum')).data;
    await operator('POST', '/api/yedek', { json: { prize: 2, yerine: view.session.yedekler[0].yedek.label } });
    const session = (await operator('GET', '/api/oturum')).data.session;
    const ceremony = stores.ankara.read().ceremony;
    const opened = session.results.map(prize => prize.winners.length);
    for (let index = 0; index < session.results.length; index++) {
      assert.deepEqual(browser.holdersFor(session, opened, index).map(holder => holder.label), toren.holdersOf(ceremony, index).map(holder => holder.label), 'ödül ' + index);
    }
    assert.deepEqual(browser.reservePoolFor(session).map(person => person.name), toren.reservePool(ceremony).map(person => person.name));
    // Her yedeğin çekildiği andaki havuz da aynı: makarada dönen isimler sunucunun havuzu.
    assert.equal(browser.reservePoolFor(session, 0).length, session.yedekler[0].havuz);
    assert.equal(browser.reservePoolFor(session, 1).length, session.yedekler[1].havuz);
    // Açılmamış ödülde ekranda kimse görünmez; çekilmekte olan yedek de görünmez.
    assert.deepEqual(browser.holdersFor(session, session.results.map(() => 0), 2), []);
    assert.deepEqual(browser.holdersFor(session, opened, 2, session.yedekler[1]).map(holder => holder.label), [session.yedekler[0].yedek.label]);
    assert.equal(browser.reservesFor(session, 2, session.yedekler[1]).length, 1);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('kazananlar Excel satırları: kazanan, gelmedi, yedek talihli', () => {
  const session = {
    results: [
      { title: 'Otel Çekilişi', winners: [{ name: 'Ali Kaya', label: 'Ali Kaya', prize: 'Otel' }] },
      { title: 'Altın Çekilişi', winners: [{ name: 'Ece Ak', label: 'Ece Ak', prize: 'Altın' }] }
    ],
    pool: [],
    yedekler: [
      { prize: 0, yerine: 'Ali Kaya', odul: 'Otel', round: 11, yedek: { name: 'Can Er', label: 'Can Er' } },
      { prize: 0, yerine: 'Can Er', odul: 'Otel', round: 12, yedek: { name: 'Nur Tan', label: 'Nur Tan' } }
    ]
  };
  assert.deepEqual(browser.winnerRows(session), [
    ['Çekiliş', 'Ödül', 'İsim', 'Durum'],
    ['Otel Çekilişi', 'Otel', 'Ali Kaya', 'Gelmedi'],
    ['Otel Çekilişi', 'Otel', 'Can Er', 'Yedek talihli, gelmedi (Ali Kaya yerine, tur 11)'],
    ['Otel Çekilişi', 'Otel', 'Nur Tan', 'Yedek talihli (Can Er yerine, tur 12)'],
    ['Altın Çekilişi', 'Altın', 'Ece Ak', 'Kazanan']
  ]);
  assert.deepEqual(browser.winnerRows(null), [['Çekiliş', 'Ödül', 'İsim', 'Durum']]);
  assert.deepEqual(browser.holdersFor(null, [], 0), []);
  assert.deepEqual(browser.reservePoolFor(null), []);
});

test('makara yalnız henüz açıklanmamış isimleri döndürür', () => {
  const session = {
    results: [
      { title: 'Otel Çekilişi', winners: [{ name: 'Ali Kaya', label: 'Ali Kaya', prize: 'Otel' }] },
      { title: 'Altın Çekilişi', winners: [{ name: 'Ece Ak', label: 'Ece Ak', prize: 'Altın' }] }
    ],
    pool: [
      { name: 'Ali Kaya', label: 'Ali Kaya' },
      { name: 'Ece Ak', label: 'Ece Ak' },
      { name: 'Can Er', label: 'Can Er' },
      { name: 'Nur Tan', label: 'Nur Tan' }
    ],
    yedekler: [
      { prize: 0, yerine: 'Ali Kaya', odul: 'Otel', round: 11, yedek: { name: 'Can Er', label: 'Can Er' } }
    ]
  };
  assert.deepEqual(browser.reelNamesFor(session, [0, 0]), ['Ali Kaya', 'Ece Ak', 'Nur Tan']);
  assert.deepEqual(browser.reelNamesFor(session, [1, 0]), ['Ece Ak', 'Nur Tan']);
  assert.deepEqual(browser.reelNamesFor(session, [1, 1]), ['Nur Tan']);
  assert.deepEqual(browser.reelNamesFor(null, []), []);
});

test('aynı gelmeyen için aynı anda iki yedek isteği: yalnız biri çekilir', async () => {
  const { server, stores, as, drawn } = await start();
  try {
    await drawn('ankara');
    const one = await as('operator', 'ankara');
    const two = await as('yonetici', 'ankara');
    const label = (await one('GET', '/api/oturum')).data.session.results[0].winners[0].label;
    const results = await Promise.all([one('POST', '/api/yedek', { json: { prize: 0, yerine: label } }), two('POST', '/api/yedek', { json: { prize: 0, yerine: label } })]);
    assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
    assert.equal(stores.ankara.read().ceremony.yedekler.length, 1);
    assert.equal(stores.ankara.events.filter(event => event.tur === 'yedek').length, 1);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('drand turu alınamazsa yedek kaydedilmez, olay yazılmaz', async () => {
  let down = false;
  const flaky = async url => (down ? { ok: false, json: async () => ({}) } : fakeFetch(url));
  const { server, stores, as, drawn } = await start({ drand: { fetchImpl: flaky, fetchBeacon: fakeBeacon, attempts: 1, waitMs: 0 } });
  try {
    await drawn('ankara');
    down = true;
    const operator = await as('operator', 'ankara');
    const label = (await operator('GET', '/api/oturum')).data.session.results[0].winners[0].label;
    const failed = await operator('POST', '/api/yedek', { json: { prize: 0, yerine: label } });
    assert.ok(failed.status >= 500, String(failed.status));
    assert.equal(stores.ankara.read().ceremony.yedekler, undefined);
    assert.equal(stores.ankara.events.some(event => event.tur === 'yedek'), false);
    down = false;
    assert.equal((await operator('POST', '/api/yedek', { json: { prize: 0, yerine: label } })).status, 200);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('yedekler havuz bitene kadar hep farklı kişiye düşer, kimse iki kez kazanmaz', async () => {
  const { server, stores, as, drawn } = await start();
  try {
    await drawn('ankara', 18);
    const operator = await as('operator', 'ankara');
    const session = (await operator('GET', '/api/oturum')).data.session;
    const picked = [];
    for (let index = 0; index < 4; index++) {
      const result = await operator('POST', '/api/yedek', { json: { prize: index, yerine: session.results[index].winners[0].label } });
      assert.equal(result.status, 200, JSON.stringify(result.data));
      picked.push(result.data.session.yedekler.at(-1).yedek.name);
      assert.equal(result.data.session.yedekler.at(-1).havuz, 4 - index);
    }
    const winners = session.results.flatMap(prize => prize.winners.map(winner => winner.name));
    assert.equal(new Set(picked.concat(winners)).size, 18);
    const none = await operator('POST', '/api/yedek', { json: { prize: 4, yerine: session.results[4].winners[0].label } });
    assert.equal(none.status, 409);
    assert.equal(stores.ankara.read().ceremony.yedekler.length, 4);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('kayıt silinince yedekler de gider; yeni törende yedek listesi boş başlar', async () => {
  const { writeResetSecret } = require('./server/sifirlama');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sil-'));
  writeResetSecret(home, '123Limak');
  const { server, stores, as, drawn } = await start({ home });
  try {
    await drawn('ankara');
    const operator = await as('operator', 'ankara');
    const label = (await operator('GET', '/api/oturum')).data.session.results[0].winners[0].label;
    assert.equal((await operator('POST', '/api/yedek', { json: { prize: 0, yerine: label } })).status, 200);
    const admin = await as('yonetici', 'ankara');
    assert.equal((await admin('POST', '/api/sil', { json: { parola: '123Limak' } })).status, 200);
    assert.equal(stores.ankara.read().ceremony, null);
    assert.equal((await operator('POST', '/api/yedek', { json: { prize: 0, yerine: label } })).status, 409);
    await drawn('ankara');
    assert.deepEqual((await operator('GET', '/api/oturum')).data.session.yedekler, []);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(home, { recursive: true, force: true });
  }
});

function dbPool() {
  const calls = [];
  return {
    calls,
    query(sql, params) {
      const text = String(sql);
      calls.push({ text, params });
      if (text.startsWith('SELECT durum')) return Promise.resolve({ rows: [{ durum: emptyState(90) }] });
      return Promise.resolve({ rowCount: 1, rows: [] });
    }
  };
}

test('yedek veritabanında yalnız kendi çekilişinin şemasına yazılır: olay ve kayıt', async () => {
  const pool = dbPool();
  const stores = await openDbStores(pool, 90);
  for (const store of Object.values(stores)) {
    const append = store.appendAudit.bind(store);
    store.events = [];
    store.appendAudit = async batch => { store.events.push(...batch); await append(batch); };
  }
  const { server, as, drawn } = await start({ stores });
  try {
    await drawn('ankara');
    const operator = await as('operator', 'ankara');
    const label = (await operator('GET', '/api/oturum')).data.session.results[0].winners[0].label;
    pool.calls.length = 0;
    assert.equal((await operator('POST', '/api/yedek', { json: { prize: 0, yerine: label } })).status, 200);
    const event = pool.calls.find(call => /INSERT INTO sahne_ankara\.olay/.test(call.text) && call.params[0] === 'yedek');
    assert.ok(event, 'olay tablosuna yedek satırı');
    assert.equal(JSON.parse(event.params[2]).govde.yerine, label);
    const saved = pool.calls.find(call => /INSERT INTO sahne_ankara\.kayit/.test(call.text));
    assert.equal(JSON.parse(saved.params[0]).ceremony.yedekler[0].yerine, label);
    assert.equal(pool.calls.some(call => /\bsahne\.(olay|kayit)/.test(call.text)), false, 'İstanbul şemasına yazılmaz');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('sahnede ana düğme ortada; yedek düğmesi yer kaplamaz', () => {
  const html = fs.readFileSync('web/index.html', 'utf8');
  assert.match(html, /footer \{ display:grid; grid-template-columns:minmax\(0,1fr\) auto minmax\(0,1fr\);/);
  // Yedek görünürken iki düğme akışta yan yana (konumlandırma yok); gizliyken yer kaplamaz.
  assert.match(html, /\.goRow \{ display:flex; gap:1\.2vw; justify-content:center; align-items:center; \}/);
  assert.equal(/\.goRow \.go\.yd \{ position:absolute/.test(html), false);
  assert.match(html, /<div class="goRow"><button class="go yd" id="yedek" type="button" hidden>YEDEK TALİHLİ<\/button><button class="go" id="go"/);
  assert.match(html, /\.go\.yd\[hidden\] \{ display:none !important; \}/);
  // Ana düğmenin gizliyken yer tutma davranışı korunur (çark dönerken düzen zıplamaz).
  assert.match(html, /\.go\[hidden\] \{ visibility:hidden; display:inline-block !important; \}/);
});
