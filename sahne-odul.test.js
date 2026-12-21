'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_PRIZES } = require('./raffle-browser');

test('varsayılan hediyeler oteller, yarım altın, Boyner ve iPhone 17 Pro', () => {
  const prizes = DEFAULT_PRIZES.map(prize => prize.prize);
  assert.deepEqual(prizes.filter(prize => /hotel|resort|spa/i.test(prize)), [
    'Limak Limra Hotel & Resort · 3 Gece',
    'Limak Arcadia Sport Resort · 3 Gece',
    'Limak Atlantis Deluxe Hotel & Resort · 3 Gece',
    'Limak Lara Deluxe Hotel & Resort · 3 Gece',
    "Limak Eurasia Luxury Hotel 5'li Spa Paketi"
  ]);
  assert.equal(prizes.some(prize => /skopje|cyprus|kıbrıs/i.test(prize)), false);
  assert.equal(prizes.includes('Yarım Altın'), true);
  // Her hediye ayrı çekiliştir: 2 yarım altın ve 2 Boyner çeki ikişer ayrı çekiliş.
  assert.equal(DEFAULT_PRIZES.filter(prize => prize.prize === 'Yarım Altın').length, 2);
  assert.equal(DEFAULT_PRIZES.filter(prize => prize.prize === 'Boyner 25.000 TL Hediye Çeki').length, 2);
  assert.equal(DEFAULT_PRIZES.every(prize => prize.count === 1 && !prize.slots), true);
  assert.equal(new Set(DEFAULT_PRIZES.map(prize => prize.title)).size, DEFAULT_PRIZES.length);
  assert.equal(prizes.some(prize => /dyson|ipad/i.test(prize)), false);
  assert.equal(prizes.includes('Boyner 25.000 TL Hediye Çeki'), true);
  assert.equal(prizes.at(-1), 'iPhone 17 Pro');
  assert.equal(prizes.includes('iPhone 17'), false);
  const source = require('fs').readFileSync('raffle-browser.js', 'utf8');
  assert.match(source, /iphone\\s\*17\\s\*pro\/\.test\(name\)\) return \{ kind: 'film', src: 'odul-gorselleri\/01-iphone-17-pro\.mp4\?v=5'/);
  assert.match(source, /video\.onended = \(\) =>[\s\S]{0,180}video\.duration - 0\.04/);
  assert.match(source, /boyner[\s\S]{0,40}12-boyner\.jpg/);
  assert.match(source, /return '3 GECE'/);
  assert.equal(source.includes('2 Gece 3 Gün'), false);
  assert.equal(source.includes('2 GECE 3 GÜN'), false);
});
