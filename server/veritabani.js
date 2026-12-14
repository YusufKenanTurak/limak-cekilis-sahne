'use strict';
const path = require('path');
const { Pool } = require('pg');
const { readEnv } = require('./kullanicilar');
const { emptyState } = require('./depo');
const { SCHEMA, APP_USER } = require('./sema');

function setting(file, name) {
  if (process.env[name]) return process.env[name];
  return file[name] || '';
}

function databaseConfig(home) {
  const file = readEnv(path.join(home, 'veritabani.env'));
  const config = {
    host: setting(file, 'PG_HOST'),
    port: Number(setting(file, 'PG_PORT') || 5432),
    database: setting(file, 'PG_DATABASE'),
    user: setting(file, 'PG_USER'),
    password: setting(file, 'PG_PASSWORD')
  };
  if (!config.host || !config.database || !config.user || !config.password) {
    throw Error('Veritabanı ayarı eksik. data\\veritabani.env içine PG_HOST, PG_PORT, PG_DATABASE, PG_USER ve PG_PASSWORD yazın.');
  }
  if (config.user !== APP_USER) throw Error('Uygulama yalnız ' + APP_USER + ' ile bağlanır.');
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) throw Error('PG_PORT geçersiz.');
  return config;
}

function openPool(home) {
  const config = databaseConfig(home);
  const pool = new Pool({
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    max: 4,
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 10000,
    application_name: 'cekilis-sahne',
    ssl: process.env.PG_SSL === '1' ? { rejectUnauthorized: true } : false
  });
  pool.on('error', () => {
    process.stderr.write('Veritabanı bağlantısı koptu.\n');
  });
  return pool;
}

async function openDbStore(pool, retentionDays) {
  let found;
  try {
    found = await pool.query('SELECT durum FROM ' + SCHEMA + '.kayit WHERE id = 1');
  } catch (error) {
    if (error && error.code === '42P01') throw Error('sahne şeması hazır değil. Bir kez scripts\\sema-kur.js çalıştırın.');
    throw error;
  }
  let state = found.rows[0] ? found.rows[0].durum : emptyState(retentionDays);
  if (typeof state === 'string') state = JSON.parse(state);
  if (!state.retentionDays) state.retentionDays = retentionDays || 90;
  return {
    read() { return state; },
    async write(next) {
      await pool.query(
        'INSERT INTO ' + SCHEMA + '.kayit (id, durum) VALUES (1, $1::jsonb) ON CONFLICT (id) DO UPDATE SET durum = EXCLUDED.durum, guncellendi = now()',
        [JSON.stringify(next)]
      );
      state = next;
    },
    async appendAudit(events) {
      if (!events || !events.length) return;
      try {
        for (const event of events) {
          await pool.query(
            'INSERT INTO ' + SCHEMA + '.olay (tur, ozet, govde) VALUES ($1, $2, $3::jsonb)',
            [event.tur, event.ozet, JSON.stringify(event)]
          );
        }
      } catch (error) {
        if (error && (error.code === '42P01' || error.code === '42501')) {
          process.stderr.write('Olay tablosu yazılamadı.\n');
          return;
        }
        throw error;
      }
    }
  };
}

module.exports = { databaseConfig, openPool, openDbStore };
