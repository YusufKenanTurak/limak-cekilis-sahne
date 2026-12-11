'use strict';
const crypto = require('crypto');

const SCRYPT = { N: 16384, r: 8, p: 1 };

function hashPassword(password, salt) {
  const used = salt || crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), used, 32, SCRYPT);
  return { salt: used.toString('hex'), hash: hash.toString('hex') };
}

function checkPassword(password, stored) {
  if (!stored || !stored.salt || !stored.hash) return false;
  const actual = hashPassword(password, Buffer.from(stored.salt, 'hex'));
  const left = Buffer.from(actual.hash, 'hex');
  const right = Buffer.from(stored.hash, 'hex');
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function randomPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#%+';
  const bytes = crypto.randomBytes(20);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

module.exports = { hashPassword, checkPassword, randomPassword };
