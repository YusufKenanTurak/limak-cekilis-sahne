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
const { readResetSecret, writeResetSecret, resetMatches } = require('./server/sifirlama');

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

async function start(resetSecret) {
  const stores = { istanbul: audited(), ankara: audited() };
  const { server } = createApp({
    root: __dirname,
    stores,
    resetSecret,
    users: ['yonetici', 'operator', 'onaylayan'].map(name => userRecord(name, name, name, name + '-test')),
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
  async function drawn(cekilis) {
    const names = Array.from({ length: 16 }, (_, index) => ['Kişi' + index, cekilis]);
    const form = multipart(excel.xlsxBytes('K', [['İsim', 'Soyisim']].concat(names)));
    const operator = await as('operator', cekilis);
    assert.equal((await operator('POST', '/api/excel', { raw: form.body, type: form.type })).status, 200);
    assert.equal((await operator('POST', '/api/onaya-gonder', { json: { prizes: varsayilanOduller(cekilis) } })).status, 200);
    assert.equal((await (await as('onaylayan', cekilis))('POST', '/api/onayla', { json: {} })).status, 200);
    assert.equal((await operator('POST', '/api/cekilis', { json: {} })).status, 200);
  }
  return { server, stores, as, drawn };
}

test('kaydı sil yalnız açık çekilişi sıfırlar, parola ve yönetici ister', async () => {
  const { server, stores, as, drawn } = await start(writeResetSecretTo('123Limak'));
  try {
    await drawn('ankara');
    await drawn('istanbul');
    const istanbulSha = stores.istanbul.read().ceremony.excel.sha256;
    const operator = await as('operator', 'ankara');
    assert.equal((await operator('POST', '/api/sil', { json: { parola: '123Limak' } })).status, 403);
    const admin = await as('yonetici', 'ankara');
    const empty = await admin('POST', '/api/sil', { json: {} });
    assert.equal(empty.status, 400);
    const wrong = await admin('POST', '/api/sil', { json: { parola: '123limak' } });
    assert.equal(wrong.status, 401);
    assert.match(wrong.data.error, /Sıfırlama parolası yanlış/);
    assert.equal(stores.ankara.read().ceremony.status, 'cekilis');
    assert.deepEqual(stores.ankara.events.filter(event => event.tur === 'sil_red').map(event => event.govde.kullanici), ['yonetici']);
    assert.equal(JSON.stringify(stores.ankara.events).includes('123limak'), false);

    const done = await admin('POST', '/api/sil', { json: { parola: '123Limak' } });
    assert.equal(done.status, 200, JSON.stringify(done.data));
    assert.equal(done.data.status, 'bos');
    assert.equal(done.data.cekilis, 'ankara');
    assert.equal(done.data.session, null);
    assert.equal(stores.ankara.read().ceremony, null);
    assert.equal(stores.ankara.read().tombstones.length, 1);
    const removed = stores.ankara.events.find(event => event.tur === 'kayit_sil');
    assert.equal(removed.govde.cekilis, 'ankara');
    assert.equal(removed.govde.durum, 'cekilis');
    assert.equal(JSON.stringify(stores.ankara.events).includes('123Limak'), false);

    // İstanbul yerinde durur.
    assert.equal(stores.istanbul.read().ceremony.status, 'cekilis');
    assert.equal(stores.istanbul.read().ceremony.excel.sha256, istanbulSha);
    assert.equal(stores.istanbul.events.some(event => /sil/.test(event.tur)), false);
    const istanbul = await as('yonetici', 'istanbul');
    assert.equal((await istanbul('GET', '/api/oturum')).data.status, 'cekilis');

    // Silinen çekiliş baştan yapılabilir; önceki kullanım ne ekrana ne sonuç dosyasına yazılır.
    await drawn('ankara');
    const again = await admin('GET', '/api/oturum');
    assert.equal(again.data.status, 'cekilis');
    assert.equal(Object.hasOwn(again.data, 'earlierCeremony'), false);
    const proof = await admin('GET', '/api/sonuc');
    assert.equal(proof.status, 200);
    assert.equal(Object.hasOwn(proof.data, 'earlierCeremony'), false);
    assert.equal(JSON.stringify(proof.data).includes('daha önce bir törende'), false);
    assert.equal(fs.readFileSync('raffle-browser.js', 'utf8').includes('daha önce bir törende'), false);
    assert.equal(fs.readFileSync('raffle-browser.js', 'utf8').includes('daha önce kullanıldığı sonuç dosyasına yazılır'), false);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('beş yanlış sıfırlama parolasından sonra silme bir süre kilitlenir', async () => {
  const { server, stores, as, drawn } = await start(writeResetSecretTo('123Limak'));
  try {
    await drawn('ankara');
    const admin = await as('yonetici', 'ankara');
    for (let i = 0; i < 5; i++) assert.equal((await admin('POST', '/api/sil', { json: { parola: 'yanlis-' + i } })).status, 401);
    assert.equal((await admin('POST', '/api/sil', { json: { parola: '123Limak' } })).status, 429);
    assert.equal(stores.ankara.read().ceremony.status, 'cekilis');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('sıfırlama parolası tanımlı değilse kayıt silinmez', async () => {
  const { server, stores, as, drawn } = await start(null);
  try {
    await drawn('ankara');
    const admin = await as('yonetici', 'ankara');
    const result = await admin('POST', '/api/sil', { json: { parola: '123Limak' } });
    assert.equal(result.status, 409);
    assert.match(result.data.error, /sifirlama-parolasi\.js/);
    assert.equal(stores.ankara.read().ceremony.status, 'cekilis');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

function writeResetSecretTo(password) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sifirlama-'));
  writeResetSecret(home, password);
  const secret = readResetSecret(home);
  fs.rmSync(home, { recursive: true, force: true });
  return secret;
}

test('sıfırlama parolası yalnız özet olarak data klasörüne yazılır', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sifirlama-'));
  try {
    assert.equal(readResetSecret(home), null);
    assert.throws(() => writeResetSecret(home, 'kisa'), /en az 8/);
    execFileSync(process.execPath, [path.join(__dirname, 'scripts', 'sifirlama-parolasi.js'), home], { env: { ...process.env, SIFIRLAMA_PAROLASI: '123Limak' } });
    const text = fs.readFileSync(path.join(home, 'sifirlama.json'), 'utf8');
    assert.equal(text.includes('123Limak'), false);
    const secret = readResetSecret(home);
    assert.equal(resetMatches(secret, '123Limak'), true);
    assert.equal(resetMatches(secret, '123limak'), false);
    assert.equal(resetMatches(null, '123Limak'), false);
    fs.writeFileSync(path.join(home, 'sifirlama.json'), '{"salt":"x","hash":"y"}');
    assert.equal(readResetSecret(home), null);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
  assert.match(fs.readFileSync('.gitignore', 'utf8'), /^data\/$/m);
  for (const name of ['raffle-browser.js', 'web/index.html', 'server/uygulama.js', 'server/sifirlama.js', 'scripts/sifirlama-parolasi.js', 'SUNUCU.md', 'cekilisler.js']) {
    assert.equal(fs.readFileSync(name, 'utf8').includes('123Limak'), false, name + ' içinde parola var');
  }
});

test('ekranda parola kutulu silme penceresi; izleyici ekranı silinen kaydı göstermez', () => {
  const html = fs.readFileSync('web/index.html', 'utf8');
  assert.match(html, /<div class="sifirla" id="purgeBox" hidden role="dialog" aria-modal="true" aria-labelledby="purgeTitle">/);
  assert.match(html, /<input class="in" id="purgePass" type="password" autocomplete="new-password" placeholder="Sıfırlama parolası">/);
  const source = fs.readFileSync('raffle-browser.js', 'utf8');
  assert.equal(/confirm\('Kayıt silinecek/.test(source), false);
  assert.match(source, /api\('\/api\/sil', \{ method: 'POST', body: JSON\.stringify\(\{ parola \}\) \}\)/);
  assert.match(source, /closePurge\(\);\s*forgetCeremony\(\);\s*applyState\(state\);/);
  assert.match(source, /prizes = cekilisler\.varsayilanOduller\(cekilis\.id\);\s*\}\s*function closePurge/);
  assert.match(source, /if \(session && !state\.session\) \{\s*forgetCeremony\(\);/);
});
