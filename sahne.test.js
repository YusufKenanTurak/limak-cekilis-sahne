'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const excel = require('./excel-list');
const draw = require('./public-draw');
const { userRecord } = require('./server/kullanicilar');
const { verifyBody, randomnessFromSignature } = require('./server/drand');
const { createApp } = require('./server/uygulama');
const { sha256 } = require('./server/kanit');

const prizes = [
  { title: 'Birincilik', prize: 'iPhone Duo', count: 1 },
  { title: 'İkincilik', slots: ['iPad Air', 'AirPods Pro'] }
];

function workbook() {
  return excel.xlsxBytes('Katılımcılar', [
    ['İsim', 'Soyisim', 'Şirket'],
    ['Zeynep', 'Demir', 'Limak'],
    ['Ece', 'Yılmaz', 'Limak'],
    ['Mert', 'Kaya', 'Nova']
  ]);
}

function multipart(fields) {
  const boundary = 'SahneSinir' + '0123456789abcdef';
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
  if (!client.options || client.options.disableBeaconVerification !== false) throw Error('imza kontrolü kapalı');
  const body = await client.get();
  if (body.round !== round) throw Error('round');
  return { round: body.round, randomness: body.randomness };
}

test('sahte drand imzası seçime giremez', async () => {
  const signature = '11'.repeat(48);
  const randomness = randomnessFromSignature(signature);
  await assert.rejects(() => verifyBody({ round: 3, randomness, signature }, 3));
});

test('imzadan türemeyen rastgelelik seçime giremez', async () => {
  await assert.rejects(() => verifyBody({ round: 3, randomness: 'ab'.repeat(32), signature: '11'.repeat(48) }, 3), /turemiyor/);
});

test('yapı etiketi çalışan algoritmayla aynıdır', () => {
  const build = JSON.parse(fs.readFileSync('build-info.json', 'utf8'));
  assert.equal(build.algorithmVersion, draw.VERSION);
  assert.equal(build.releaseVersion, fs.readFileSync('VERSION', 'utf8').trim());
  const files = ['raffle-browser.js', 'package.json'];
  for (const dir of ['server', 'scripts', 'web']) {
    for (const name of fs.readdirSync(dir)) if (/\.(js|html|ps1)$/.test(name)) files.push(path.join(dir, name));
  }
  const joined = files.map(name => fs.readFileSync(name, 'utf8')).join('\n');
  assert.equal(joined.includes('draw-algorithm-v1'), false);
  assert.equal(fs.readFileSync('raffle-browser.js', 'utf8').includes('localStorage.setItem'), false);
  const page = fs.readFileSync('web/index.html', 'utf8');
  assert.match(page, /id="proofLine"/);
  const winnersScreen = page.slice(page.indexOf('id="sum"'), page.indexOf('id="pr"'));
  assert.match(winnersScreen, /id="saveResultSum"/);
  assert.match(winnersScreen, /Sonuç dosyası/);
  assert.match(fs.readFileSync('raffle-browser.js', 'utf8'), /\$\('saveResultSum'\)\.onclick = saveResult/);
  assert.match(page, /id="excelHash"/);
  assert.match(page, /font-size:10px/);
  assert.equal(fs.readFileSync('web/dogrula.html', 'utf8').includes('type="password"'), false);
  for (const name of ['web/dogrula.js', 'web/kanit.js']) {
    const source = fs.readFileSync(name, 'utf8').trim();
    assert.match(source, /^\(function \(\) \{/);
    assert.match(source, /\}\)\(\);$/);
  }
});

test('kilitli excel, ayrı onay ve hesapsız doğrulama', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sahne-'));
  const bytes = workbook();
  const { server, store } = createApp({
    root: __dirname,
    home,
    retentionDays: 90,
    users: [
      userRecord('yonetici', 'yonetici', 'Yönetici', 'yonetici-test'),
      userRecord('operator', 'operator', 'Operatör', 'operator-test'),
      userRecord('onaylayan', 'onaylayan', 'Onaylayan', 'onay-test'),
      userRecord('denetci', 'denetci', 'Denetçi', 'denetci-test'),
      userRecord('izleyici', 'izleyici', 'İzleyici', 'izleyici-test')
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
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: response.status, data };
  }
  try {
    const health = await call('GET', '/api/sistem');
    assert.equal(health.data.algorithmVersion, draw.VERSION);
    const kaynak = await call('GET', '/api/kaynak');
    assert.equal(kaynak.status, 200);
    assert.equal(kaynak.data.algorithmVersion, draw.VERSION);
    const drawFile = kaynak.data.files.find(file => file.name === 'public-draw.js');
    assert.equal(drawFile.sha256, sha256(fs.readFileSync('public-draw.js')));
    const closed = await call('GET', '/api/hazirlik');
    assert.equal(closed.status, 401);
    const upper = await call('POST', '/api/giris', { json: { username: 'YONETICI', password: 'yonetici-test' } });
    assert.equal(upper.status, 200);
    await call('POST', '/api/cikis', { json: {} });

    cookie = '';
    const admin = await call('POST', '/api/giris', { json: { username: 'yonetici', password: 'yonetici-test' } });
    assert.equal(admin.status, 200);
    const first = multipart([{ name: 'dosya', filename: 'liste.xlsx', body: bytes }, { name: 'tur', body: 'liste' }]);
    const adminFile = await call('POST', '/api/excel', { raw: first.body, type: first.type });
    assert.equal(adminFile.status, 200, JSON.stringify(adminFile.data));
    assert.equal((await call('POST', '/api/onaya-gonder', { json: { prizes } })).status, 200);
    const self = await call('POST', '/api/onayla', { json: {} });
    assert.equal(self.status, 403);
    assert.equal((await call('POST', '/api/temizle', { json: {} })).status, 200);
    await call('POST', '/api/cikis', { json: {} });

    const operator = await call('POST', '/api/giris', { json: { username: 'operator', password: 'operator-test' } });
    assert.equal(operator.status, 200);
    const uploaded = await call('POST', '/api/excel', { raw: first.body, type: first.type });
    assert.equal(uploaded.status, 200);
    assert.equal(uploaded.data.excelSha256, sha256(bytes));
    assert.equal(uploaded.data.count, 3);
    assert.equal(JSON.stringify(uploaded.data).includes('bytes'), false);
    const own = await call('POST', '/api/onayla', { json: {} });
    assert.equal(own.status, 403);
    assert.equal((await call('POST', '/api/onaya-gonder', { json: { prizes } })).status, 200);
    await call('POST', '/api/cikis', { json: {} });

    assert.equal((await call('POST', '/api/giris', { json: { username: 'onaylayan', password: 'onay-test' } })).status, 200);
    const approved = await call('POST', '/api/onayla', { json: {} });
    assert.equal(approved.status, 200, JSON.stringify(approved.data));
    assert.equal(approved.data.announcedRound, 9);
    assert.equal((await call('POST', '/api/cekilis', { json: {} })).status, 403);
    await call('POST', '/api/cikis', { json: {} });

    await call('POST', '/api/giris', { json: { username: 'operator', password: 'operator-test' } });
    assert.equal((await call('POST', '/api/excel', { raw: first.body, type: first.type })).status, 409);
    assert.equal((await call('POST', '/api/oduller', { json: { prizes } })).status, 409);
    const drawn = await call('POST', '/api/cekilis', { json: {} });
    assert.equal(drawn.status, 200, JSON.stringify(drawn.data));
    assert.equal(drawn.data.session.record.algorithm, draw.VERSION);
    assert.equal(drawn.data.session.record.excelSha256, sha256(bytes));
    const expected = await draw.winnersFromBeacon(await draw.prepare(
      [{ name: 'Zeynep Demir', company: 'Limak' }, { name: 'Ece Yılmaz', company: 'Limak' }, { name: 'Mert Kaya', company: 'Nova' }],
      prizes,
      beacon(10, 'bb')
    ), beacon(10, 'bb'));
    assert.deepEqual(drawn.data.session.results.map(prize => prize.winners.map(winner => [winner.label, winner.prize])), expected.map(prize => prize.winners.map(winner => [winner.label, winner.prize])));
    const proof = await call('GET', '/api/sonuc');
    assert.equal(proof.data.excelSha256, sha256(bytes));
    assert.equal(proof.data.algorithm, draw.VERSION);
    assert.equal(proof.data.approvedBy, 'onaylayan');
    assert.equal(proof.data.drawnBy, 'operator');
    assert.equal(proof.data.denetim.map(event => event.tur).join(','), 'kilit,onay,cekilis,yayin');
    assert.equal(proof.data.provider, draw.CHAIN);
    assert.equal(Object.hasOwn(proof.data, 'people'), false);
    assert.equal(fs.existsSync(path.join(home, 'depo.enc')), false);

    cookie = '';
    const file = multipart([
      { name: 'excel', filename: 'liste.xlsx', body: bytes },
      { name: 'sonuc', filename: 'cekilis-sonuc.json', body: Buffer.from(JSON.stringify(proof.data)) }
    ]);
    const verified = await call('POST', '/api/dogrula', { raw: file.body, type: file.type });
    assert.equal(verified.status, 200, JSON.stringify(verified.data));
    assert.equal(verified.data.ok, true);

    const changed = Buffer.from(bytes);
    changed[changed.length - 1] ^= 1;
    const other = multipart([
      { name: 'excel', filename: 'liste.xlsx', body: changed },
      { name: 'sonuc', filename: 'cekilis-sonuc.json', body: Buffer.from(JSON.stringify(proof.data)) }
    ]);
    const mismatch = await call('POST', '/api/dogrula', { raw: other.body, type: other.type });
    assert.equal(mismatch.status, 422);

    const tampered = structuredClone(proof.data);
    tampered.results[0].winners[0].label = 'Başka Kişi · Limak';
    const bad = multipart([
      { name: 'excel', filename: 'liste.xlsx', body: bytes },
      { name: 'sonuc', filename: 'cekilis-sonuc.json', body: Buffer.from(JSON.stringify(tampered)) }
    ]);
    assert.equal((await call('POST', '/api/dogrula', { raw: bad.body, type: bad.type })).status, 422);

    await call('POST', '/api/giris', { json: { username: 'operator', password: 'operator-test' } });
    assert.equal((await call('POST', '/api/excel', { raw: first.body, type: first.type })).status, 409);
    await call('POST', '/api/cikis', { json: {} });
    await call('POST', '/api/giris', { json: { username: 'izleyici', password: 'izleyici-test' } });
    assert.equal((await call('POST', '/api/excel', { raw: first.body, type: first.type })).status, 403);
    const watch = await call('GET', '/api/hazirlik');
    assert.equal(watch.data.people.length, 0);
    assert.equal(watch.data.session.pool.length, 3);
    await call('POST', '/api/cikis', { json: {} });
    await call('POST', '/api/giris', { json: { username: 'yonetici', password: 'yonetici-test' } });
    assert.equal((await call('POST', '/api/saklama', { json: { days: 1 } })).status, 200);
    const aged = store.read();
    aged.ceremony.createdAt = Date.now() - 3 * 24 * 60 * 60 * 1000;
    store.write(aged);
    const gone = await call('GET', '/api/hazirlik');
    assert.equal(gone.data.status, 'bos');
    assert.equal(gone.data.count, 0);
    assert.equal((await call('GET', '/api/sonuc')).status, 410);
    const again = await call('POST', '/api/excel', { raw: first.body, type: first.type });
    assert.equal(again.status, 200, JSON.stringify(again.data));
    assert.equal(again.data.earlierCeremony, true);
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(home, { recursive: true, force: true });
  }
});
