'use strict';

const DRAW_SPEED = 18;
const LAND_SLOW = 5;
const STOP_BOOST = 0.5;
const STOP_BOOST_SPEED = 62;
const STOP_DECEL = 4.2;
const reelTiming = {
  draw: DRAW_SPEED,
  slow: LAND_SLOW,
  boost: STOP_BOOST,
  boostSpeed: STOP_BOOST_SPEED,
  decel: STOP_DECEL
};

function landingPlan(pos, speed, timing) {
  const v0 = Math.max(speed, timing.draw * 0.9);
  const vBoost = Math.max(timing.boostSpeed, v0 * 1.5);
  const boostDist = (v0 + vBoost) * timing.boost / 2;
  const decelDist = (vBoost + timing.slow) * timing.decel / 2;
  const travel = boostDist + decelDist;
  const to = Math.ceil(pos + travel + timing.slow * 0.75);
  const cruise = Math.max(0, (to - pos - travel) / timing.slow);
  return { from: pos, to, v0, vBoost, travel, cruise };
}

function landingMotion(elapsed, plan, timing) {
  const slow = timing.slow;
  const boost = timing.boost;
  const decel = timing.decel;
  const boostEnd = plan.from + (plan.v0 + plan.vBoost) * boost / 2;
  if (elapsed < boost) {
    const share = elapsed / boost;
    const delta = plan.vBoost - plan.v0;
    return {
      speed: plan.v0 + delta * (1 - Math.cos(Math.PI * share)) / 2,
      pos: plan.from + plan.v0 * elapsed + delta * elapsed / 2 - delta * boost / (2 * Math.PI) * Math.sin(Math.PI * share)
    };
  }
  if (elapsed < boost + decel) {
    const e = elapsed - boost;
    const share = e / decel;
    const drop = plan.vBoost - slow;
    return {
      speed: slow + drop * (1 + Math.cos(Math.PI * share)) / 2,
      pos: boostEnd + (slow + drop / 2) * e + drop * decel / (2 * Math.PI) * Math.sin(Math.PI * share)
    };
  }
  if (elapsed < boost + decel + plan.cruise) {
    return {
      speed: slow,
      pos: plan.from + plan.travel + slow * (elapsed - boost - decel)
    };
  }
  const settle = elapsed - boost - decel - plan.cruise;
  return {
    speed: 0,
    pos: plan.to + 0.14 * Math.exp(-settle * 14) * Math.sin(settle * 34),
    settled: settle >= 0.45
  };
}

function placeWinner(names, index, to) {
  const count = names.length;
  const slot = ((to % count) + count) % count;
  if (slot === index) return names;
  const copy = names.slice();
  const held = copy[slot];
  copy[slot] = copy[index];
  copy[index] = held;
  return copy;
}

module.exports = {
  DRAW_SPEED,
  LAND_SLOW,
  STOP_BOOST,
  STOP_BOOST_SPEED,
  STOP_DECEL,
  reelTiming,
  landingPlan,
  landingMotion,
  placeWinner
};
