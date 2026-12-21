'use strict';
// "Kaydı sil" için ayrı sıfırlama parolası. Parolanın kendisi hiçbir yere yazılmaz;
// yalnız scrypt özeti data\sifirlama.json dosyasında durur. data klasörü depoya girmez.
const fs = require('fs');
const path = require('path');
const { hashPassword, checkPassword } = require('./parola');

const FILE = 'sifirlama.json';
const MIN_LENGTH = 8;

function resetFile(home) {
  return path.join(home, FILE);
}

function readResetSecret(home) {
  if (!home) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(resetFile(home), 'utf8'));
    if (!/^[0-9a-f]{32}$/.test(parsed.salt) || !/^[0-9a-f]{64}$/.test(parsed.hash)) return null;
    return { salt: parsed.salt, hash: parsed.hash };
  } catch {
    return null;
  }
}

function writeResetSecret(home, password) {
  const value = String(password || '');
  if (value.length < MIN_LENGTH) throw Error('Sıfırlama parolası en az ' + MIN_LENGTH + ' karakter olmalı.');
  fs.mkdirSync(home, { recursive: true });
  const stored = hashPassword(value);
  fs.writeFileSync(resetFile(home), JSON.stringify({ salt: stored.salt, hash: stored.hash, guncellendi: new Date().toISOString() }, null, 2) + '\n', { mode: 0o600 });
  return resetFile(home);
}

function resetMatches(secret, password) {
  return !!secret && checkPassword(String(password || ''), secret);
}

module.exports = { FILE, MIN_LENGTH, readResetSecret, writeResetSecret, resetMatches };
