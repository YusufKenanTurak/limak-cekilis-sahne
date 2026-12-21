'use strict';
const { Client } = require('pg');
const { SCHEMA, APP_USER, DRAW_SCHEMAS } = require('../server/sema');
const { CEKILISLER } = require('../cekilisler');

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

// Görevli hesapları yalnız ana şemada durur.
function userTableStatements(schema) {
  return [
    'CREATE TABLE IF NOT EXISTS ' + schema + '.kullanici (' +
    'kullanici_adi text PRIMARY KEY, ' +
    'rol text NOT NULL, ' +
    'ad text NOT NULL, ' +
    'parola_ozeti text NOT NULL, ' +
    'parola_tuzu text NOT NULL)'
  ];
}

// Her çekilişin kendi tabloları. Var olan tabloyu silmez, eksikse tamamlar.
function drawTableStatements(schema) {
  return [
    'CREATE SCHEMA IF NOT EXISTS ' + schema,
    'CREATE TABLE IF NOT EXISTS ' + schema + '.kayit (' +
    'id integer PRIMARY KEY CHECK (id = 1), ' +
    'durum jsonb NOT NULL, ' +
    'guncellendi timestamptz NOT NULL DEFAULT now())',
    'CREATE TABLE IF NOT EXISTS ' + schema + '.olay (' +
    'id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, ' +
    'zaman timestamptz NOT NULL DEFAULT now(), ' +
    'tur text NOT NULL, ' +
    'ozet text NOT NULL, ' +
    'govde jsonb NOT NULL)',
    'CREATE TABLE IF NOT EXISTS ' + schema + '.yukleme (' +
    'id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, ' +
    'zaman timestamptz NOT NULL DEFAULT now(), ' +
    'tur text NOT NULL CHECK (tur IN (\'liste\', \'haric\')), ' +
    'dosya_adi text NOT NULL, ' +
    'sha256 text NOT NULL, ' +
    'bayt bytea NOT NULL, ' +
    'yukleyen text NOT NULL)',
    'CREATE TABLE IF NOT EXISTS ' + schema + '.sonuc (' +
    'id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, ' +
    'zaman timestamptz NOT NULL DEFAULT now(), ' +
    'excel_sha256 text NOT NULL, ' +
    'liste_ozeti text NOT NULL, ' +
    'tur_no integer, ' +
    'ceken text NOT NULL, ' +
    'sonuc_ozeti text NOT NULL, ' +
    'sonuc jsonb NOT NULL)',
    'CREATE OR REPLACE FUNCTION ' + schema + '.olay_degismez() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION \'olay kaydi degistirilemez\'; END $$',
    'CREATE OR REPLACE FUNCTION ' + schema + '.satir_degismez() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION \'satir degistirilemez\'; END $$',
    'DROP TRIGGER IF EXISTS olay_degismez ON ' + schema + '.olay',
    'CREATE TRIGGER olay_degismez BEFORE UPDATE OR DELETE ON ' + schema + '.olay FOR EACH ROW EXECUTE PROCEDURE ' + schema + '.olay_degismez()',
    'DROP TRIGGER IF EXISTS yukleme_degismez ON ' + schema + '.yukleme',
    'CREATE TRIGGER yukleme_degismez BEFORE UPDATE OR DELETE ON ' + schema + '.yukleme FOR EACH ROW EXECUTE PROCEDURE ' + schema + '.satir_degismez()',
    'DROP TRIGGER IF EXISTS sonuc_degismez ON ' + schema + '.sonuc',
    'CREATE TRIGGER sonuc_degismez BEFORE UPDATE OR DELETE ON ' + schema + '.sonuc FOR EACH ROW EXECUTE PROCEDURE ' + schema + '.satir_degismez()'
  ];
}

function grantStatements(schema) {
  const app = ident(APP_USER);
  return [
    'REVOKE ALL ON SCHEMA ' + schema + ' FROM PUBLIC',
    'GRANT USAGE ON SCHEMA ' + schema + ' TO ' + app,
    'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ' + schema + ' TO ' + app,
    'REVOKE UPDATE, DELETE ON ' + schema + '.olay FROM ' + app,
    'GRANT SELECT, INSERT ON ' + schema + '.olay TO ' + app,
    'REVOKE UPDATE, DELETE ON ' + schema + '.yukleme FROM ' + app,
    'GRANT SELECT, INSERT ON ' + schema + '.yukleme TO ' + app,
    'REVOKE UPDATE, DELETE ON ' + schema + '.sonuc FROM ' + app,
    'GRANT SELECT, INSERT ON ' + schema + '.sonuc TO ' + app,
    'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ' + schema + ' TO ' + app,
    'ALTER DEFAULT PRIVILEGES IN SCHEMA ' + schema + ' GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ' + app
  ];
}

function schemaPlan() {
  const plan = [];
  for (const [id, schema] of Object.entries(DRAW_SCHEMAS)) {
    const statements = drawTableStatements(schema);
    if (schema === SCHEMA) statements.splice(1, 0, ...userTableStatements(schema));
    plan.push({ id, schema, statements: statements.concat(grantStatements(schema)) });
  }
  return plan;
}

async function ensureSchema(adminUser, adminPassword, database) {
  const client = clientFor(database, adminUser, adminPassword);
  await client.connect();
  try {
    await client.query('BEGIN');
    for (const step of schemaPlan()) {
      for (const sql of step.statements) await client.query(sql);
    }
    await client.query('COMMIT');
    for (const step of schemaPlan()) {
      const draw = CEKILISLER.find(item => item.id === step.id);
      process.stdout.write('Şema hazır: ' + step.schema + ' / ' + database + ' (' + (draw ? draw.ad : step.id) + ' çekilişi' + (step.schema === SCHEMA ? ' ve görevli hesapları' : '') + ')\n');
    }
    process.stdout.write('Uygulama kullanıcısı: ' + APP_USER + '\n');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

async function main() {
  if (process.argv.includes('--yazdir')) {
    for (const step of schemaPlan()) process.stdout.write('-- ' + step.id + '\n' + step.statements.join(';\n') + ';\n');
    return;
  }
  const adminUser = process.env.PG_ADMIN_USER;
  const adminPassword = process.env.PG_ADMIN_PASSWORD;
  const database = process.env.PG_DATABASE;
  if (!adminUser || !adminPassword || !process.env.PG_HOST || !database) {
    throw Error('PG_HOST, PG_PORT, PG_DATABASE, PG_ADMIN_USER ve PG_ADMIN_PASSWORD bu komutun ortamında olmalı. Uygulama bu hesapla açılmaz.');
  }
  await ensureDatabase(adminUser, adminPassword, database);
  await ensureSchema(adminUser, adminPassword, database);
}

if (require.main === module) {
  main().catch(error => {
    process.stderr.write((error && error.message ? error.message : 'Şema kurulamadı.') + '\n');
    process.exit(1);
  });
}

module.exports = { schemaPlan, drawTableStatements, userTableStatements, grantStatements, ident };
