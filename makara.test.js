'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const makara = require('./makara');

test('durdur yavaş turdan hızlanıp uzun yavaşlar ve hesaplanan kişide durur', () => {
  const timing = makara.reelTiming;
  assert.equal(timing.boost, 0.5);
  assert.ok(timing.draw < 24);
  assert.ok(timing.decel >= 4);
  assert.ok(timing.boostSpeed / timing.draw >= 3);

  const plan = makara.landingPlan(10.2, timing.draw, timing);
  assert.ok(plan.v0 <= timing.draw);
  assert.ok(plan.vBoost >= plan.v0 * 3);
  assert.equal(plan.to, Math.round(plan.to));
  assert.deepEqual(makara.landingPlan(10.2, timing.draw, timing), plan);

  let previous = makara.landingMotion(0, plan, timing);
  assert.ok(Math.abs(previous.speed - plan.v0) < 1e-9);
  const midBoost = makara.landingMotion(timing.boost / 2, plan, timing);
  assert.ok(midBoost.speed > plan.v0 + (plan.vBoost - plan.v0) * 0.4);
  for (let step = 1; step <= 8; step++) {
    const motion = makara.landingMotion(timing.boost * step / 8, plan, timing);
    assert.ok(motion.speed >= previous.speed - 1e-9);
    assert.ok(motion.pos >= previous.pos - 1e-9);
    previous = motion;
  }
  assert.ok(Math.abs(previous.speed - plan.vBoost) < 1e-6);

  previous = makara.landingMotion(timing.boost, plan, timing);
  for (let step = 1; step <= 16; step++) {
    const motion = makara.landingMotion(timing.boost + timing.decel * step / 16, plan, timing);
    assert.ok(motion.speed <= previous.speed + 1e-6);
    assert.ok(motion.pos >= previous.pos - 1e-6);
    previous = motion;
  }
  assert.ok(Math.abs(previous.speed - timing.slow) < 1e-6);
  const earlySlow = makara.landingMotion(timing.boost + timing.decel * 0.25, plan, timing);
  assert.ok(earlySlow.speed > plan.vBoost * 0.7);

  const landed = makara.landingMotion(timing.boost + timing.decel + plan.cruise, plan, timing);
  assert.ok(Math.abs(landed.pos - plan.to) < 1e-6);
  const almost = makara.landingMotion(timing.boost + timing.decel + plan.cruise + 0.2, plan, timing);
  assert.equal(almost.settled, false);
  const done = makara.landingMotion(timing.boost + timing.decel + plan.cruise + 0.5, plan, timing);
  assert.equal(done.settled, true);

  const names = ['Ayşe Demir', 'Deniz Kaya', 'Ece Acar', 'Can Yılmaz'];
  const placed = makara.placeWinner(names, 1, plan.to);
  const slot = ((plan.to % placed.length) + placed.length) % placed.length;
  assert.equal(placed[slot], 'Deniz Kaya');
  assert.deepEqual(names, ['Ayşe Demir', 'Deniz Kaya', 'Ece Acar', 'Can Yılmaz']);
});
