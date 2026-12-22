'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { parseByteRange, createApp } = require('./server/uygulama');
const { userRecord } = require('./server/kullanicilar');

test('Safari Range başlığı açık uç, kapalı aralık ve sondan kesiti çözer', () => {
  assert.deepEqual(parseByteRange('bytes=0-1', 1000), { start: 0, end: 1 });
  assert.deepEqual(parseByteRange('bytes=0-', 1000), { start: 0, end: 999 });
  assert.deepEqual(parseByteRange('bytes=10-19', 1000), { start: 10, end: 19 });
  assert.deepEqual(parseByteRange('bytes=-500', 1000), { start: 500, end: 999 });
  assert.deepEqual(parseByteRange('bytes=-5000', 1000), { start: 0, end: 999 });
  assert.equal(parseByteRange('bytes=-0', 1000), 'unsatisfiable');
  assert.equal(parseByteRange('bytes=1000-', 1000), 'unsatisfiable');
  assert.equal(parseByteRange('bytes=20-10', 1000), 'unsatisfiable');
  assert.equal(parseByteRange('', 1000), null);
  assert.equal(parseByteRange('bytes=-', 1000), null);
});

test('ses dosyası Safari Range isteğine 206 döner', async () => {
  const { server } = createApp({
    root: __dirname,
    users: [userRecord('operator', 'operator', 'Operatör', 'operator-test')]
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const size = fs.statSync('web/ses/acilis.mp3').size;
  try {
    const probe = await fetch(base + '/ses/acilis.mp3', { headers: { Range: 'bytes=0-1' } });
    assert.equal(probe.status, 206);
    assert.equal(probe.headers.get('content-range'), 'bytes 0-1/' + size);
    assert.equal(probe.headers.get('accept-ranges'), 'bytes');
    assert.equal((await probe.arrayBuffer()).byteLength, 2);

    const open = await fetch(base + '/ses/acilis.mp3', { headers: { Range: 'bytes=0-' } });
    assert.equal(open.status, 206);
    assert.equal(open.headers.get('content-range'), 'bytes 0-' + (size - 1) + '/' + size);
    assert.equal((await open.arrayBuffer()).byteLength, size);

    const tail = await fetch(base + '/ses/acilis.mp3', { headers: { Range: 'bytes=-500' } });
    assert.equal(tail.status, 206);
    assert.equal(tail.headers.get('content-range'), 'bytes ' + (size - 500) + '-' + (size - 1) + '/' + size);
    assert.equal((await tail.arrayBuffer()).byteLength, 500);

    const bad = await fetch(base + '/ses/acilis.mp3', { headers: { Range: 'bytes=' + size + '-' } });
    assert.equal(bad.status, 416);
    assert.equal(bad.headers.get('content-range'), 'bytes */' + size);

    const head = await fetch(base + '/ses/acilis.mp3', { method: 'HEAD', headers: { Range: 'bytes=0-1' } });
    assert.equal(head.status, 206);
    assert.equal(head.headers.get('content-length'), '2');
    assert.equal((await head.arrayBuffer()).byteLength, 0);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
