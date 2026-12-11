'use strict';
const crypto = require('crypto');
const draw = require('../public-draw');
const roster = require('../roster');
const excel = require('../excel-list');
const { verifiedRound } = require('./drand');

function sha256(bytes) {
  return crypto.createHash('sha256').update(Buffer.from(bytes)).digest('hex');
}

function sheetProtected(bytes) {
  const text = Buffer.from(bytes).toString('latin1');
  return text.includes('<sheetProtection') || text.includes('<workbookProtection');
}

async function peopleFrom(bytes) {
  const incoming = await excel.readRosterFile('liste.xlsx', bytes);
  return roster.addPeople([], incoming);
}

function poolOf(people, excluded) {
  return roster.eligible(people, excluded || []);
}

async function listOf(people, excluded, prizes) {
  const pool = poolOf(people, excluded).map(person => ({ name: person.name, company: person.company || '' }));
  return draw.listHash(draw.canonicalPeople(pool), draw.canonicalPrizes(prizes));
}

function sameWinners(expected, actual) {
  if (!Array.isArray(expected) || expected.length !== actual.length) return false;
  return expected.every((prize, index) => {
    const other = actual[index];
    const left = (prize.winners || []).map(winner => winner.label + '\u0000' + winner.prize);
    const right = other.winners.map(winner => winner.label + '\u0000' + winner.prize);
    return left.length === right.length && left.every((value, place) => value === right[place]);
  });
}

async function verifyPackage({ excelBytes, exclusionBytes, result, drand }) {
  const lines = [];
  if (!result || typeof result !== 'object') return { ok: false, lines: ['Sonuç dosyası okunamadı.'] };
  if (sha256(excelBytes) !== result.excelSha256) {
    return { ok: false, lines: ['Excel dosyasının SHA-256 değeri sonuç dosyasındaki değerle aynı değil. Bu, çekilişe verilen kilitli dosya değil.'] };
  }
  lines.push('Excel dosyasının SHA-256 değeri sonuçtaki değerle aynı.');
  const loaded = await peopleFrom(excelBytes);
  let excluded = [];
  if (result.exclusionSha256) {
    if (!exclusionBytes) return { ok: false, lines: lines.concat('Sonuç bir hariç dosyası bekliyor. O dosyayı da verin.') };
    if (sha256(exclusionBytes) !== result.exclusionSha256) return { ok: false, lines: lines.concat('Hariç dosyasının SHA-256 değeri tutmuyor.') };
    excluded = (await peopleFrom(exclusionBytes)).people;
    lines.push('Hariç dosyasının SHA-256 değeri tutuyor.');
  }
  if (result.algorithm !== draw.VERSION) {
    return { ok: false, lines: lines.concat('Sonuçtaki algoritma bu programın çalışan algoritması değil. Sonuç: ' + result.algorithm + '. Program: ' + draw.VERSION + '.') };
  }
  lines.push('Algoritma adı programla aynı: ' + draw.VERSION + '.');
  const listHash = await listOf(loaded.people, excluded, result.prizes);
  if (listHash !== result.listHash) {
    return { ok: false, lines: lines.concat('Excel’den çıkan isim ve ödül listesinin özeti sonuçtaki liste özetiyle aynı değil.') };
  }
  lines.push('Liste özeti, bu Excel’den çıkan kişiler ve sonuçtaki ödüllerle aynı.');
  const deps = drand || {};
  const announced = await verifiedRound(result.announcedRound, deps);
  if (announced.round !== result.announcedRound) return { ok: false, lines: lines.concat('Duyurulan tur doğrulanamadı.') };
  lines.push('Duyurulan tur ' + announced.round + ' drand imzasıyla doğrulandı.');
  const beacon = await verifiedRound(result.round, deps);
  if (beacon.round !== result.round || result.round !== result.announcedRound + 1 || beacon.randomness !== result.randomness) {
    return { ok: false, lines: lines.concat('Çekiliş turu, duyurulan turun bir sonraki turu değil ya da rastgelelik sonuçla aynı değil.') };
  }
  lines.push('Çekiliş turu ' + beacon.round + ' ve rastgelelik, imza kontrolünden sonra sonuçla aynı.');
  const record = await draw.prepare(poolOf(loaded.people, excluded).map(person => ({ name: person.name, company: person.company || '' })), result.prizes, beacon);
  if (record.listHash !== result.listHash || record.announcedRound !== result.announcedRound) {
    return { ok: false, lines: lines.concat('Kayıt yeniden kurulamadı.') };
  }
  const winners = await draw.winnersFromBeacon(record, beacon);
  if (!sameWinners(result.results, winners)) {
    return { ok: false, lines: lines.concat('Aynı dosya ve aynı tur yeniden hesaplandığında sonuçtaki isimler çıkmıyor. Sonuç dosyası değiştirilmiş.') };
  }
  lines.push('Kazananlar yeniden hesaplandı ve sonuç dosyasındaki isimlerle aynı.');
  lines.push('Sonuç: Bu Excel ile bu sonuç dosyası aynı çekilişi gösteriyor.');
  return { ok: true, lines };
}

module.exports = { sha256, sheetProtected, peopleFrom, listOf, verifyPackage, sameWinners };
