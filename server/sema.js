'use strict';

const SCHEMA = 'sahne';
const APP_USER = 'appuser';

if (!/^[a-z]+$/.test(SCHEMA) || !/^[a-z]+$/.test(APP_USER)) {
  throw Error('Veritabanı hedefi sabit değil.');
}

module.exports = { SCHEMA, APP_USER };
