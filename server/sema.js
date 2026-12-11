'use strict';

const SCHEMA = 'sahne';
const APP_USER = 'appuser_cekilis';

if (!/^[a-z]+$/.test(SCHEMA) || !/^[a-z][a-z0-9_]*$/.test(APP_USER)) {
  throw Error('Veritabanı hedefi sabit değil.');
}

module.exports = { SCHEMA, APP_USER };
