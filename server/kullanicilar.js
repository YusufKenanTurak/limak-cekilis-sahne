'use strict';
const fs = require('fs');
const path = require('path');
const { hashPassword, randomPassword } = require('./parola');

const ACCOUNTS = [
  ['YONETICI', 'yonetici', 'yonetici', 'Yönetici'],
  ['OPERATOR', 'operator', 'operator', 'Operatör'],
  ['ONAYLAYAN', 'onaylayan', 'onaylayan', 'Onaylayan'],
  ['DENETCI', 'denetci', 'denetci', 'Denetçi'],
  ['IZLEYICI', 'izleyici', 'izleyici', 'İzleyici']
];

function readEnv(file) {
  if (!fs.existsSync(file)) return {};
  const out = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return out;
}

function writeEnv(file, values) {
  const body = Object.entries(values).map(([key, value]) => key + '=' + value).join('\r\n') + '\r\n';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body, { encoding: 'utf8', mode: 0o600 });
}

function userRecord(username, role, display, password) {
  return { username, role, display, ...hashPassword(password) };
}

function createSecrets(home) {
  const envFile = path.join(home, 'kullanicilar.env');
  const userFile = path.join(home, 'users.json');
  fs.mkdirSync(home, { recursive: true });
  if (fs.existsSync(userFile)) return { created: false, envFile, userFile };
  const passwords = {};
  const users = ACCOUNTS.map(([key, username, role, display]) => {
    passwords[key] = randomPassword();
    return userRecord(username, role, display, passwords[key]);
  });
  const dataKey = require('crypto').randomBytes(32).toString('hex');
  fs.writeFileSync(userFile, JSON.stringify({ users }, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  writeEnv(envFile, { DATA_KEY: dataKey });
  return { created: true, passwords, dataKey, envFile, userFile };
}

function loadUsers(home) {
  const userFile = path.join(home, 'users.json');
  const envFile = path.join(home, 'kullanicilar.env');
  if (!fs.existsSync(userFile)) throw Error('Kullanıcı kaydı yok. Önce node scripts/olustur-gizli.js çalıştırın.');
  const parsed = JSON.parse(fs.readFileSync(userFile, 'utf8'));
  const env = readEnv(envFile);
  if (!/^[0-9a-f]{64}$/.test(env.DATA_KEY || '')) throw Error('DATA_KEY eksik. data/kullanicilar.env dosyasını kurun.');
  return { users: parsed.users, dataKey: Buffer.from(env.DATA_KEY, 'hex') };
}

function replacePassword(home, username, password) {
  const { users } = loadUsers(home);
  const found = users.find(user => user.username === username);
  if (!found) throw Error('Kullanıcı yok.');
  const next = userRecord(found.username, found.role, found.display, password);
  const merged = users.map(user => user.username === username ? next : user);
  fs.writeFileSync(path.join(home, 'users.json'), JSON.stringify({ users: merged }, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
}

module.exports = { ACCOUNTS, createSecrets, loadUsers, replacePassword, userRecord, readEnv };
