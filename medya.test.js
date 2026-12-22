'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { userRecord } = require('./server/kullanicilar');
const { createApp } = require('./server/uygulama');

async function withServer(work) {
  const { server } = createApp({
    root: __dirname,
    users: [userRecord('yonetici', 'yonetici', 'Yönetici', 'yonetici-test')]
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    await work('http://127.0.0.1:' + server.address().port);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

async function ranged(base, route, range, method) {
  const headers = range ? { Range: range } : {};
  const response = await fetch(base + route, { method: method || 'GET', headers });
  const body = Buffer.from(await response.arrayBuffer());
  return { status: response.status, headers: response.headers, body };
}

test('açık uçlu Range medya dosyasının tamamını verir, 1 MB tavanı yoktur', async () => {
  const audio = fs.readFileSync(path.join(__dirname, 'web', 'ses', 'upbeat.mp3'));
  const video = fs.readFileSync(path.join(__dirname, 'web', 'marka', 'perde-acilis-1080.mp4'));
  assert.ok(audio.length > 1024 * 1024);
  assert.ok(video.length > 1024 * 1024);
  await withServer(async base => {
    const open = await ranged(base, '/ses/upbeat.mp3?v=1', 'bytes=0-');
    assert.equal(open.status, 206);
    assert.equal(open.headers.get('content-range'), 'bytes 0-' + (audio.length - 1) + '/' + audio.length);
    assert.equal(open.headers.get('content-length'), String(audio.length));
    assert.equal(open.body.length, audio.length);
    assert.equal(Buffer.compare(open.body, audio), 0);

    const rest = await ranged(base, '/ses/upbeat.mp3', 'bytes=1048576-');
    assert.equal(rest.status, 206);
    assert.equal(rest.body.length, audio.length - 1048576);
    assert.equal(Buffer.compare(rest.body, audio.subarray(1048576)), 0);

    const curtain = await ranged(base, '/marka/perde-acilis-1080.mp4?v=9', 'bytes=0-');
    assert.equal(curtain.status, 206);
    assert.equal(curtain.headers.get('content-range'), 'bytes 0-' + (video.length - 1) + '/' + video.length);
    assert.equal(curtain.body.length, video.length);
    assert.equal(Buffer.compare(curtain.body, video), 0);
  });
});

test('sonek Range son baytları verir, geçersiz aralık 416 döner', async () => {
  const audio = fs.readFileSync(path.join(__dirname, 'web', 'ses', 'upbeat.mp3'));
  await withServer(async base => {
    const suffix = await ranged(base, '/ses/upbeat.mp3', 'bytes=-500');
    assert.equal(suffix.status, 206);
    assert.equal(suffix.headers.get('content-range'), 'bytes ' + (audio.length - 500) + '-' + (audio.length - 1) + '/' + audio.length);
    assert.equal(suffix.body.length, 500);
    assert.equal(Buffer.compare(suffix.body, audio.subarray(audio.length - 500)), 0);

    const mid = await ranged(base, '/ses/upbeat.mp3', 'bytes=100-199');
    assert.equal(mid.status, 206);
    assert.equal(mid.body.length, 100);
    assert.equal(Buffer.compare(mid.body, audio.subarray(100, 200)), 0);

    const missing = await ranged(base, '/ses/upbeat.mp3', 'bytes=' + audio.length + '-');
    assert.equal(missing.status, 416);
    assert.equal(missing.headers.get('content-range'), 'bytes */' + audio.length);
    assert.equal(missing.body.length, 0);

    const ignored = await ranged(base, '/ses/upbeat.mp3', 'bytes=9-3');
    assert.equal(ignored.status, 200);
    assert.equal(ignored.body.length, audio.length);

    const head = await ranged(base, '/ses/upbeat.mp3', 'bytes=0-', 'HEAD');
    assert.equal(head.status, 206);
    assert.equal(head.headers.get('content-length'), String(audio.length));
    assert.equal(head.body.length, 0);
  });
});
