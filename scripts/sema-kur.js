'use strict';
const { Client } = require('pg');
const { SCHEMA, APP_USER } = require('../server/sema');

function ident(value) {
  if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(value)) throw Error('Veritabanı adı geçersiz.');
  return '"' + value.replace(/"/g, '""') + '"';
}

function literal(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function clientFor(database, user, password) {
  return new Client({
    host: process.env.PG_HOST,
    port: Number(process.env.PG_PORT || 5432),
    database,
    user,
    password,
    connectionTimeoutMillis: 8000,
    application_name: 'cekilis-sahne-sema',
    ssl: process.env.PG_SSL === '1' ? { rejectUnauthorized: true } : false
  });
}

async function ensureDatabase(adminUser, adminPassword, database) {
  const admin = clientFor('postgres', adminUser, adminPassword);
  await admin.connect();
  try {
    const found = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (!found.rowCount) {
      await admin.query('CREATE DATABASE ' + ident(database) + " ENCODING 'UTF8' TEMPLATE template0");
      process.stdout.write('Veritabanı oluşturuldu: ' + database + '\n');
    }
    const role = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [APP_USER]);
    if (!role.rowCount) {
      if (!process.env.PG_PASSWORD) throw Error(APP_USER + ' rolü yok. PG_PASSWORD bu komutun ortamında olmalı.');
      await admin.query('CREATE ROLE ' + ident(APP_USER) + ' LOGIN PASSWORD ' + literal(process.env.PG_PASSWORD));
      process.stdout.write('Uygulama rolü oluşturuldu: ' + APP_USER + '\n');
    }
    await admin.query('GRANT CONNECT ON DATABASE ' + ident(database) + ' TO ' + ident(APP_USER));
  } finally {
    await admin.end();
  }
}

async function ensureSchema(adminUser, adminPassword, database) {
  const client = clientFor(database, adminUser, adminPassword);
  await client.connect();
  try {
    await client.query('CREATE SCHEMA IF NOT EXISTS ' + SCHEMA);
    await client.query(
      'CREATE TABLE IF NOT EXISTS ' + SCHEMA + '.kayit (' +
      'id integer PRIMARY KEY CHECK (id = 1), ' +
      'durum jsonb NOT NULL, ' +
      'guncellendi timestamptz NOT NULL DEFAULT now())'
    );
    await client.query(
      'CREATE TABLE IF NOT EXISTS ' + SCHEMA + '.kullanici (' +
      'kullanici_adi text PRIMARY KEY, ' +
      'rol text NOT NULL, ' +
      'ad text NOT NULL, ' +
      'parola_ozeti text NOT NULL, ' +
      'parola_tuzu text NOT NULL)'
    );
    await client.query('REVOKE ALL ON SCHEMA ' + SCHEMA + ' FROM PUBLIC');
    await client.query('GRANT USAGE ON SCHEMA ' + SCHEMA + ' TO ' + ident(APP_USER));
    await client.query('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ' + SCHEMA + ' TO ' + ident(APP_USER));
    await client.query('ALTER DEFAULT PRIVILEGES IN SCHEMA ' + SCHEMA + ' GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ' + ident(APP_USER));
    process.stdout.write('Şema hazır: ' + SCHEMA + ' / ' + database + '\n');
    process.stdout.write('Uygulama kullanıcısı: ' + APP_USER + '\n');
  } finally {
    await client.end();
  }
}

async function main() {
  const adminUser = process.env.PG_ADMIN_USER;
  const adminPassword = process.env.PG_ADMIN_PASSWORD;
  const database = process.env.PG_DATABASE;
  if (!adminUser || !adminPassword || !process.env.PG_HOST || !database) {
    throw Error('PG_HOST, PG_PORT, PG_DATABASE, PG_ADMIN_USER ve PG_ADMIN_PASSWORD bu komutun ortamında olmalı. Uygulama bu hesapla açılmaz.');
  }
  await ensureDatabase(adminUser, adminPassword, database);
  await ensureSchema(adminUser, adminPassword, database);
}

main().catch(error => {
  process.stderr.write((error && error.message ? error.message : 'Şema kurulamadı.') + '\n');
  process.exit(1);
});
