'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { giftLine, bandFontSize, ornamentLayout, STAGE_CLEAR, BAND_BOTTOM, stageName, DEFAULT_PRIZES } = require('./raffle-browser');

test('otel hediyesi bantta kupondaki gibi 2 yetişkin ve gece sayısıyla yazılır', () => {
  assert.equal(giftLine('Limak Limra Hotel & Resort · 3 Gece'), '2 Yetişkin · Limak Limra Hotel & Resort · 3 Gece');
  assert.equal(giftLine('Limak Arcadia Sport Resort · 3 Gece'), '2 Yetişkin · Limak Arcadia Sport Resort · 3 Gece');
  assert.equal(giftLine('  Limak Lara Deluxe Hotel &  Resort ·  3 Gece '), '2 Yetişkin · Limak Lara Deluxe Hotel & Resort · 3 Gece');
  assert.equal(giftLine('2 Yetişkin · Limak Limra Hotel & Resort · 3 Gece'), '2 Yetişkin · Limak Limra Hotel & Resort · 3 Gece');
  assert.equal(giftLine('Limak Cyprus Deluxe Hotel · 2 yetiskin · 3 Gece'), 'Limak Cyprus Deluxe Hotel · 2 yetiskin · 3 Gece');
});

test('otel dışındaki hediyeler bantta girildiği gibi kalır', () => {
  assert.equal(giftLine("Limak Eurasia Luxury Hotel 5'li Spa Paketi"), "Limak Eurasia Luxury Hotel 5'li Spa Paketi");
  assert.equal(giftLine('Yarım Altın'), 'Yarım Altın');
  assert.equal(giftLine('Boyner 25.000 TL Hediye Çeki'), 'Boyner 25.000 TL Hediye Çeki');
  assert.equal(giftLine('iPhone 17 Pro'), 'iPhone 17 Pro');
  assert.equal(giftLine('Yarım Altın Çekilişi'), 'Yarım Altın Çekilişi');
  assert.equal(giftLine(''), '');
  assert.equal(giftLine(undefined), '');
});

test('varsayılan otel hediyelerinin hepsi bantta 2 yetişkin · otel · 3 gece okunur', () => {
  const hotels = DEFAULT_PRIZES.filter(prize => /hotel|resort/i.test(prize.prize) && /gece/i.test(prize.prize));
  assert.equal(hotels.length, 4);
  for (const prize of hotels) assert.match(giftLine(stageName(prize)), /^2 Yetişkin · Limak .+ · 3 Gece$/);
  assert.equal(DEFAULT_PRIZES.filter(prize => /yeti[şs]kin/i.test(giftLine(stageName(prize)))).length, 4);
});

test('bant yazısı tek satıra sığacak kadar küçülür, sığmazsa iki satıra iner', () => {
  assert.deepEqual(bandFontSize(800, 1600, 70, 30), { size: 70, wrap: false });
  assert.deepEqual(bandFontSize(1600, 1600, 70, 30), { size: 70, wrap: false });
  assert.deepEqual(bandFontSize(2000, 1600, 70, 30), { size: 56, wrap: false });
  assert.deepEqual(bandFontSize(5000, 1000, 70, 30), { size: 30, wrap: true });
  assert.deepEqual(bandFontSize(0, 1000, 70, 30), { size: 70, wrap: false });
  assert.deepEqual(bandFontSize(1000, 0, 70, 30), { size: 70, wrap: false });
  assert.deepEqual(bandFontSize(1000, 900, 0, 30), { size: 0, wrap: false });
  assert.deepEqual(bandFontSize(1000, 900, 50, 80), { size: 50, wrap: true });
});

test('sahnede süsler yalnız kenarlarda durur, makaranın ve isimlerin önüne düşmez', () => {
  const stage = ornamentLayout('sahne');
  assert.ok(stage.length >= 4);
  for (const item of stage) {
    const half = item.size / 2;
    assert.ok(item.left + half < STAGE_CLEAR[0] || item.left - half > STAGE_CLEAR[1], 'süs ortada: ' + item.left);
    assert.ok(item.len >= BAND_BOTTOM.sahne, 'top bandın arkasında kalıyor: ' + item.len);
    assert.ok(item.len + item.size < 40, 'süs makaranın hizasına iniyor: ' + item.len);
  }
  assert.ok(stage.some(item => item.left < 50) && stage.some(item => item.left > 50));
});

test('hediye ekranında süsler tavandan sarkar, topları bandın altında görünür', () => {
  const gift = ornamentLayout('hediye');
  assert.ok(gift.length >= 8);
  for (const item of gift) {
    assert.ok(item.len >= BAND_BOTTOM.hediye + 2, 'top bandın arkasında kalıyor: ' + item.len);
    assert.ok(item.left < 25 || item.left > 75, 'süs hediye görselinin önüne düşüyor: ' + item.left);
    assert.ok(['gold', 'silver', 'blue'].includes(item.color));
    assert.ok(Number.isFinite(item.delay) && item.delay <= 0);
    assert.ok(item.swing > 0 && item.swing < 5);
  }
  assert.ok(gift.some(item => item.star));
  assert.deepEqual(ornamentLayout('hediye'), gift);
});

test('iki ekran da hediyeyi en üstte sarı bantta gösterir', () => {
  const html = fs.readFileSync('web/index.html', 'utf8');
  const intro = html.slice(html.indexOf('<div class="pr intro" id="pr"'), html.indexOf('<div class="cel" id="cel"'));
  assert.match(intro, /<div class="susler" data-mode="hediye" aria-hidden="true"><\/div>\s*<div class="top bant"><div class="k" id="prKicker"><\/div><div class="p" id="prName" data-max="[\d.]+" data-min="[\d.]+"><\/div><\/div>/);
  const header = html.slice(html.indexOf('<header>'), html.indexOf('</header>'));
  assert.match(header, /<div class="bant sahneBant"><div class="p" id="prize" data-max="[\d.]+" data-min="[\d.]+"><\/div><\/div>/);
  assert.match(header, /id="title"/);
  assert.match(html, /<div class="wrap" id="wrap" hidden>\s*<div class="susler" data-mode="sahne" aria-hidden="true"><\/div>/);
  assert.match(html, /\.pr \.top\.bant \{ top:9vh;/);
  assert.match(html, /url\(marka\/dalga\.jpg\) center\/cover/);
  assert.match(html, /\.wrap::before \{ content:""; position:absolute; inset:-3%; background:url\(marka\/cizgiler\.jpg\)/);
  assert.match(html, /prefers-reduced-motion:reduce\) \{ \.sus \{ animation:none; \}/);
  assert.match(html, /raffle\.bundle\.js\?v=27/);
  const source = fs.readFileSync('raffle-browser.js', 'utf8');
  assert.match(source, /\$\('prName'\)\.textContent = giftLine\(stageName\(prize\)\);/);
  assert.match(source, /\$\('prize'\)\.textContent = prize\.slots \? prize\.slots\.map\(giftLine\)\.join\(' · '\) : giftLine\(prize\.prize\);\s*fitBand\(\$\('prize'\)\);/);
  assert.match(source, /panel\.hidden = false;\s*fitBand\(\$\('prName'\)\);/);
  assert.match(source, /addEventListener\('resize', \(\) => \{ reelH = 0; fitBands\(\); \}\);/);
  assert.match(source, /hangOrnaments\(\);\s*prepareClaps\(\);/);
});
