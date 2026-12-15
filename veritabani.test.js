'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const excel = require('./excel-list');
const { userRecord } = require('./server/kullanicilar');
const { createApp } = require('./server/uygulama');
const { emptyState } = require('./server/depo');
const { openDbStore } = require('./server/veritabani');

function fakePool(mode) {
  const calls = [];
  return {
    calls,
    query(sql) {
      const text = String(sql);
      calls.push(text);
      if (text.includes('SELECT durum')) return Promise.resolve({ rows: [{ durum: emptyState(90) }] });
      if (mode === 'down' && text.includes('.kayit')) return Promise.reject(Object.assign(Error('down'), { code: '08006' }));
      if (mode === 'audit' && text.includes('.olay')) return Promise.reject(Object.assign(Error('yok'), { code: '42P01' }));
      return Promise.resolve({ rowCount: 1, rows: [] });
    }
  };
}

test('veritabanı yazılamazsa çekiliş kaydı bellekte kalır', async () => {
  const pool = fakePool('down');
  const store = await openDbStore(pool, 90);
  const next = emptyState(90);
  next.ceremony = {
    uploadedBy: 'operator',
    excel: { fileName: 'liste.xlsx', sha256: 'aa', bytes: Buffer.from('excel').toString('base64') },
    exclusion: null,
    proof: {
      excelSha256: 'aa', listHash: 'bb', round: 10, drawnBy: 'operator', prizes: [], results: []
    }
  };
  await store.write(next);
  assert.equal(store.read().ceremony.excel.sha256, 'aa');
  assert.ok(pool.calls.some(sql => sql.includes('.yukleme')));
  assert.ok(pool.calls.some(sql => sql.includes('.sonuc')));
  await store.appendAudit([{ tur: 'kilit', ozet: 'aa', govde: { tur: 'kilit' } }]);
});

test('olay tablosu yoksa denetim yazısı çekilişi düşürmez', async () => {
  const pool = fakePool('audit');
  const store = await openDbStore(pool, 90);
  await store.appendAudit([{ tur: 'onay', ozet: 'bb', govde: {} }]);
  assert.equal(store.read().ceremony, null);
});

test('başarısız giriş olay kaydına yazılır ve parola yazılmaz', async () => {
  const events = [];
  let failWrite = false;
  const { server } = createApp({
    root: __dirname,
    users: [userRecord('operator', 'operator', 'Operatör', 'operator-test')],
    store: {
      read() { return emptyState(90); },
      async write() {},
      async appendAudit(batch) {
        if (failWrite) throw Error('olay kapalı');
        events.push(...batch);
      }
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  async function attempt(password) {
    return fetch(base + '/api/giris', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Cekilis': '1' },
      body: JSON.stringify({ username: 'operator', password })
    });
  }
  try {
    const failed = await attempt('yanlis-parola');
    const failedBody = await failed.json();
    assert.equal(failed.status, 401);
    assert.equal(failedBody.error, 'Giriş yapılamadı.');
    assert.equal(events.length, 1);
    assert.equal(events[0].tur, 'giris_red');
    assert.equal(events[0].govde.kullanici, 'operator');
    assert.equal(events[0].govde.neden, 'parola');
    assert.equal(events[0].govde.deneme, 1);
    assert.equal(JSON.stringify(events).includes('yanlis-parola'), false);
    const opened = await attempt('operator-test');
    assert.equal(opened.status, 200);
    assert.equal(events[1].tur, 'giris');
    assert.equal(events[1].govde.kullanici, 'operator');
    assert.equal(events[1].govde.rol, 'operator');
    assert.equal(JSON.stringify(events).includes('operator-test'), false);
    failWrite = true;
    const again = await attempt('baska-yanlis');
    assert.equal(again.status, 401);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('kayıt yazısı hata verse de Excel yüklemesi tamamlanır', async () => {
  const bytes = excel.xlsxBytes('Katılımcılar', [['İsim', 'Soyisim', 'Şirket'], ['Ayşe', 'Yılmaz', 'Limak']]);
  const { server } = createApp({
    root: __dirname,
    users: [userRecord('operator', 'operator', 'Operatör', 'operator-test')],
    store: {
      read() { return emptyState(90); },
      async write() { throw Error('db kapalı'); }
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const login = await fetch(base + '/api/giris', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Cekilis': '1' },
      body: JSON.stringify({ username: 'operator', password: 'operator-test' })
    });
    const cookie = login.headers.getSetCookie()[0].split(';')[0];
    const boundary = 'SinirTesti';
    const body = Buffer.concat([
      Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="dosya"; filename="liste.xlsx"\r\n\r\n'),
      Buffer.from(bytes),
      Buffer.from('\r\n--' + boundary + '\r\nContent-Disposition: form-data; name="tur"\r\n\r\nliste\r\n--' + boundary + '--\r\n')
    ]);
    const uploaded = await fetch(base + '/api/excel', {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/form-data; boundary=' + boundary, 'X-Cekilis': '1', Cookie: cookie },
      body
    });
    const data = await uploaded.json();
    assert.equal(uploaded.status, 200, JSON.stringify(data));
    assert.equal(typeof data.excelSha256, 'string');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
