'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_PRIZES } = require('./raffle-browser');

test('varsayılan hediyeler dört Antalya oteli, yarım altın, Boyner ve iPhone 17 Pro', () => {
  const prizes = DEFAULT_PRIZES.map(prize => prize.prize);
  assert.deepEqual(prizes.filter(prize => /hotel|resort|spa/i.test(prize)), [
    'Limak Limra Hotel & Resort · 2 Gece 3 Gün',
    'Limak Arcadia Sport Resort · 2 Gece 3 Gün',
    'Limak Atlantis Deluxe Hotel & Resort · 2 Gece 3 Gün',
    'Limak Lara Deluxe Hotel & Resort · 2 Gece 3 Gün',
    "Limak Eurasia Luxury Hotel 5'li Spa Paketi"
  ]);
  assert.equal(prizes.some(prize => /skopje|cyprus|kıbrıs/i.test(prize)), false);
  assert.equal(prizes.includes('Yarım Altın'), true);
  assert.equal(prizes.includes('Dyson V16 Piston Animal Submarine'), true);
  assert.equal(prizes.includes('iPad Air'), true);
  assert.equal(prizes.includes('Boyner 25.000 TL Hediye Çeki'), true);
  assert.equal(prizes.at(-1), 'iPhone 17 Pro');
  assert.equal(prizes.includes('iPhone 17'), false);
  const source = require('fs').readFileSync('raffle-browser.js', 'utf8');
  assert.match(source, /iphone\\s\*17\\s\*pro[\s\S]{0,120}01-iphone-17-pro\.svg/);
  assert.match(source, /boyner[\s\S]{0,40}12-boyner\.svg/);
});
