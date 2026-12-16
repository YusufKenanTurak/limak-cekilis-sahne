'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { isGold, tickCount, tickSamples, goldPieces, nextClap, openingSeek, musicLevel, duckedLevel, CLAP_LEVEL, CLAP_BED_LEVEL } = require('./raffle-browser');

test('makara her isimde tıkırdar, boşta susar', () => {
  assert.equal(tickCount(1.2, 1.8, true), 0);
  assert.equal(tickCount(1.8, 2.1, true), 1);
  assert.equal(tickCount(1.1, 6.4, true), 2);
  assert.equal(tickCount(1.1, 6.4, false), 0);
  assert.equal(tickCount(4.2, 4.0, true), 0);
  const data = tickSamples(48000);
  assert.ok(data.length > 1000 && data.length < 1600);
  let peak = 0;
  for (let i = 0; i < 500; i++) peak = Math.max(peak, Math.abs(data[i]));
  assert.ok(peak > 0.35);
  assert.ok(Math.abs(data[data.length - 1]) < 0.08);
});

test('altın görselinde paralar yukarıdan düşüyor sayılır', () => {
  assert.equal(isGold({ prize: 'Yarım Altın' }), true);
  assert.equal(isGold({ prize: 'iPhone 18', title: 'iPhone Çekilişi' }), false);
  const pieces = goldPieces(24);
  assert.equal(pieces.length, 24);
  assert.ok(pieces.every(piece => piece.delay <= 0 && piece.left >= 0 && piece.left < 100 && piece.duration >= 3));
  assert.ok(pieces.some(piece => piece.delay < -1));
  assert.equal(fs.readFileSync('raffle-browser.js', 'utf8').includes('playLogo'), false);
  const page = fs.readFileSync('web/index.html', 'utf8');
  assert.match(page, /\.pr\.photoMode \.spin \{ animation:photoIn 1s cubic-bezier\(\.2,\.9,\.3,1\) both; \}/);
  assert.equal(page.includes('sway'), false);
});

test('tebrik alkışı her çekiliş sonunda dört kayıttan birini seçer', () => {
  assert.equal(nextClap(0), 0);
  assert.equal(nextClap(0.24), 0);
  assert.equal(nextClap(0.25), 1);
  assert.equal(nextClap(0.5), 2);
  assert.equal(nextClap(0.99), 3);
  assert.deepEqual([0, 0.2, 0.45, 0.7, 0.95].map(nextClap), [0, 0, 1, 2, 3]);
  assert.equal(nextClap(Number.NaN), 0);
  assert.equal(nextClap(-0.2), 3);
  const heard = new Set();
  for (let i = 0; i < 400; i++) heard.add(nextClap(Math.random()));
  assert.deepEqual([...heard].sort((a, b) => a - b), [0, 1, 2, 3]);
  assert.equal(CLAP_BED_LEVEL, 0.1);
  assert.equal(duckedLevel(0.5), 0.1);
  assert.equal(duckedLevel(0.25), 0.1);
  assert.equal(duckedLevel(1), 0.1);
  assert.equal(duckedLevel(0), 0);
  assert.equal(duckedLevel(Number.NaN), 0);
  const source = fs.readFileSync('raffle-browser.js', 'utf8');
  assert.equal(source.includes('music.volume = base'), false);
  assert.match(source, /function prepareClaps\(\)/);
  assert.match(source, /function duckDrawMusic\(clap\)/);
  assert.match(source, /duckDrawMusic\(clip\)/);
  assert.match(source, /music\.volume = target/);
  assert.match(source, /playClap\(Math\.random\(\)\)/);
  assert.match(source, /video\.currentTime >= 1\.45/);
  assert.equal(source.includes("sound('tezahurat'); playClap"), false);
  assert.equal(fs.existsSync('web/ses/alkis-1.mp3'), true);
  assert.equal(fs.existsSync('web/ses/alkis-2.mp3'), true);
  assert.equal(fs.existsSync('web/ses/alkis-3.mp3'), true);
  assert.equal(fs.existsSync('web/ses/alkis-4.mp3'), true);
});

test('perde sesi görüntüyle gider, çekiliş müziği durdurunca iner', () => {
  assert.equal(musicLevel('opening'), 0.5);
  assert.equal(musicLevel('spin'), 0.5);
  assert.equal(musicLevel('hold'), 0.25);
  assert.equal(CLAP_LEVEL, 1);
  assert.equal(openingSeek(1, 1.05, 15.5), null);
  assert.equal(openingSeek(4, 3.5, 15.5), 4);
  assert.equal(openingSeek(15.48, 10, 15.5), null);
  assert.equal(openingSeek(0, 0, 15.5), null);
  assert.equal(openingSeek(-1, 0, 15.5), null);
  const source = fs.readFileSync('raffle-browser.js', 'utf8');
  assert.match(fs.readFileSync('web/index.html', 'utf8'), /perde-acilis-1080\.mp4\?v=8/);
  assert.match(source, /video\.removeAttribute\('poster'\)/);
  assert.match(source, /if \(index >= 0\) goTo\(index, true\);\s*curtain\.hidden = true;/);
  assert.match(source, /ses\/acilis\.mp3\?v=1/);
  assert.match(source, /ses\/upbeat\.mp3\?v=1/);
  assert.match(source, /function startDrawMusic\(\)/);
  assert.match(source, /function holdDrawMusic\(\)/);
  assert.match(source, /gain\.gain\.value = 0\.22/);
  assert.equal(fs.existsSync('web/ses/acilis.mp3'), true);
  assert.equal(fs.existsSync('web/ses/upbeat.mp3'), true);
});
