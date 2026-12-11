'use strict';
const fs = require('fs');
const path = require('path');
const { hashPassword, randomPassword } = require('./parola');
const { SCHEMA } = require('./sema');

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

function normalizeUsername(value) {
  return String(value || '').trim().replaceAll('İ', 'i').replaceAll('ı', 'i').toLowerCase();
}

function userRecord(username, role, display, password) {
  return { username, role, display, ...hashPassword(password) };
}

async function createSecrets(pool, home) {
  const existing = await pool.query('SELECT count(*)::int AS n FROM ' + SCHEMA + '.kullanici');
  if (existing.rows[0].n > 0) return { created: false, imported: false };
  const userFile = path.join(home, 'users.json');
  if (fs.existsSync(userFile)) {
    const parsed = JSON.parse(fs.readFileSync(userFile, 'utf8'));
    for (const user of parsed.users) {
      await pool.query(
        'INSERT INTO ' + SCHEMA + '.kullanici (kullanici_adi, rol, ad, parola_ozeti, parola_tuzu) VALUES ($1, $2, $3, $4, $5)',
        [user.username, user.role, user.display, user.hash, user.salt]
      );
    }
    return { created: false, imported: true };
  }
  const passwords = {};
  for (const [key, username, role, display] of ACCOUNTS) {
    passwords[key] = randomPassword();
    const user = userRecord(username, role, display, passwords[key]);
    await pool.query(
      'INSERT INTO ' + SCHEMA + '.kullanici (kullanici_adi, rol, ad, parola_ozeti, parola_tuzu) VALUES ($1, $2, $3, $4, $5)',
      [user.username, user.role, user.display, user.hash, user.salt]
    );
  }
  return { created: true, imported: false, passwords };
}

async function loadUsers(pool) {
  const result = await pool.query('SELECT kullanici_adi, rol, ad, parola_ozeti, parola_tuzu FROM ' + SCHEMA + '.kullanici ORDER BY kullanici_adi');
  if (!result.rows.length) throw Error('Kullanıcı kaydı yok. Önce node scripts/olustur-gizli.js çalıştırın.');
  return result.rows.map(row => ({
    username: row.kullanici_adi,
    role: row.rol,
    display: row.ad,
    hash: row.parola_ozeti,
    salt: row.parola_tuzu
  }));
}

async function replacePassword(pool, username, password) {
  const next = userRecord(username, '', '', password);
  const result = await pool.query(
    'UPDATE ' + SCHEMA + '.kullanici SET parola_ozeti = $2, parola_tuzu = $3 WHERE kullanici_adi = $1',
    [username, next.hash, next.salt]
  );
  if (!result.rowCount) throw Error('Kullanıcı yok.');
}

module.exports = { ACCOUNTS, createSecrets, loadUsers, replacePassword, userRecord, readEnv, normalizeUsername };
