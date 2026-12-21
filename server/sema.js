'use strict';
const { CEKILISLER } = require('../cekilisler');

// Görevli hesapları bu şemada durur. İstanbul çekilişinin kayıtları da buradadır.
const SCHEMA = 'sahne';
const APP_USER = 'appuser_cekilis';
// Her çekilişin tören kaydı, olay, yükleme ve sonuç tabloları kendi şemasındadır.
const DRAW_SCHEMAS = Object.freeze(Object.fromEntries(CEKILISLER.map(item => [item.id, item.sema])));

const SAFE = /^[a-z][a-z_]{0,40}$/;
const values = Object.values(DRAW_SCHEMAS);
if (!SAFE.test(SCHEMA) || !/^[a-z][a-z0-9_]*$/.test(APP_USER) || !values.every(name => SAFE.test(name)) ||
  new Set(values).size !== values.length || !values.includes(SCHEMA)) {
  throw Error('Veritabanı hedefi sabit değil.');
}

module.exports = { SCHEMA, APP_USER, DRAW_SCHEMAS };
