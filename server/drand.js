'use strict';
const crypto = require('crypto');
const { fetchBeacon } = require('drand-client');
const draw = require('../public-draw');

function randomnessFromSignature(signature) {
  const hex = String(signature || '');
  const bytes = Buffer.from(hex, 'hex');
  if (!/^[0-9a-f]{96}$/.test(hex) || bytes.length !== 48) throw Error('Imza uzunlugu gecersiz.');
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

async function verifyBody(body, round, fetchBeaconImpl) {
  const derived = randomnessFromSignature(body && body.signature);
  if (derived !== (body && body.randomness)) throw Error('Rastgelelik imzadan turemiyor.');
  const check = fetchBeaconImpl || fetchBeacon;
  const beacon = await check({
    options: { disableBeaconVerification: false },
    get: async () => body,
    chain: () => ({ info: async () => ({ public_key: draw.PUBLIC_KEY, schemeID: draw.SCHEME, hash: draw.CHAIN }) })
  }, round);
  if (beacon.round !== round || beacon.randomness !== derived || !/^[0-9a-f]{64}$/.test(beacon.randomness)) throw Error('Drand imzasi dogrulanamadi.');
  return { round: beacon.round, randomness: beacon.randomness, signature: String(body.signature) };
}

async function fetchJson(url, deps) {
  const fetchImpl = deps.fetchImpl || fetch;
  const response = await fetchImpl(url);
  if (!response.ok) throw Error('Rastgelelik kaynağına ulaşılamadı.');
  return response.json();
}

async function verifiedRound(round, deps) {
  const options = deps || {};
  const attempts = options.attempts || 40;
  const waitMs = options.waitMs == null ? 500 : options.waitMs;
  let error;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const body = await fetchJson('https://api.drand.sh/' + draw.CHAIN + '/public/' + round, options);
      return await verifyBody(body, round, options.fetchBeacon);
    } catch (caught) {
      error = caught;
      if (attempt + 1 < attempts && waitMs) await new Promise(resolve => setTimeout(resolve, waitMs));
    }
  }
  throw error || Error('Rastgelelik kaynağına ulaşılamadı.');
}

async function verifiedLatest(deps) {
  const body = await fetchJson('https://api.drand.sh/' + draw.CHAIN + '/public/latest', deps || {});
  if (!Number.isSafeInteger(body.round) || body.round < 1) throw Error('Tur numarası doğrulanamadı.');
  return verifyBody(body, body.round, deps && deps.fetchBeacon);
}

module.exports = { randomnessFromSignature, verifyBody, verifiedRound, verifiedLatest };
