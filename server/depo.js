'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function emptyState(retentionDays) {
  return { version: 1, retentionDays: retentionDays || 90, ceremony: null, archive: [], tombstones: [], access: [] };
}

function encrypt(key, state) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(state), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64');
}

function decrypt(key, packed) {
  const data = Buffer.from(packed, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8'));
}

function openStore(file, key, retentionDays) {
  let state = emptyState(retentionDays);
  if (fs.existsSync(file)) state = decrypt(key, fs.readFileSync(file, 'utf8'));
  if (!state.retentionDays) state.retentionDays = retentionDays || 90;
  return {
    read() { return state; },
    write(next) {
      state = next;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, encrypt(key, state));
      fs.renameSync(tmp, file);
    }
  };
}

module.exports = { emptyState, encrypt, decrypt, openStore };
