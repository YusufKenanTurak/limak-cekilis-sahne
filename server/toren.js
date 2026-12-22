'use strict';
const crypto = require('crypto');
const { createSession } = require('../draw-session');
const { sha256, sheetProtected, peopleFrom, listOf } = require('./kanit');
const { appendEvent, proofSha256 } = require('./denetim');
const kimlikMod = require('./kimlik');
const publicDraw = require('../public-draw');
const roster = require('../roster');

const EDITORS = new Set(['yonetici', 'operator']);
const APPROVERS = new Set(['yonetici', 'onaylayan']);
const DRAWERS = new Set(['yonetici', 'operator']);
const WATCHERS = new Set(['yonetici', 'operator', 'onaylayan', 'izleyici']);
const PEOPLE = new Set(['yonetici', 'operator', 'onaylayan']);

function fail(status, message) {
  const error = Error(message);
  error.status = status;
  return error;
}

function prizeSlots(prizes) {
  return (prizes || []).reduce((sum, prize) => sum + (Number(prize.count) || 0), 0);
}

function drawable(ceremony) {
  if (!ceremony || !ceremony.excel) return false;
  const pool = roster.eligible(ceremony.people || [], ceremony.excluded || []);
  if (!pool.length) return false;
  if (!ceremony.prizes || !ceremony.prizes.length) return true;
  return pool.length >= prizeSlots(ceremony.prizes);
}

function assertDrawable(ceremony) {
  const pool = roster.eligible((ceremony && ceremony.people) || [], (ceremony && ceremony.excluded) || []);
  if (!pool.length) throw fail(409, 'Çekilişte kimse kalmadı.');
  if (pool.length < prizeSlots(ceremony.prizes)) throw fail(409, 'Katılımcı sayısı kazanan sayısından az.');
}

function cleanPrizes(input) {
  if (!Array.isArray(input) || !input.length || input.length > 50) throw fail(400, 'Ödül listesi geçersiz.');
  return input.map(prize => {
    const slots = Array.isArray(prize.slots) ? prize.slots.map(slot => String(slot || '').trim()).filter(Boolean) : null;
    const count = slots && slots.length ? slots.length : Math.max(1, Math.min(20, Number.parseInt(prize.count, 10) || 1));
    return {
      title: String(prize.title || '').trim(),
      prize: String((slots && slots[0]) || prize.prize || '').trim(),
      count,
      slots: slots && slots.length > 1 ? slots : null
    };
  });
}

function summary(ceremony) {
  if (!ceremony) return null;
  return {
    excelSha256: ceremony.excel.sha256,
    listHash: ceremony.listHash || null,
    announcedRound: ceremony.announcedRound || null,
    round: ceremony.round || null,
    purgedAt: ceremony.purgedAt || null
  };
}

function tombstone(ceremony, now) {
  return { excelSha256: ceremony.excel.sha256, listHash: ceremony.listHash || null, at: now };
}

function known(state, sha, listHash) {
  const rows = state.tombstones.concat(state.archive.map(item => ({ excelSha256: item.excelSha256, listHash: item.listHash })));
  return rows.some(item => item.excelSha256 === sha || (listHash && item.listHash && item.listHash === listHash));
}

function wipe(ceremony, now) {
  const kept = summary(ceremony);
  kept.purgedAt = now;
  ceremony.people = [];
  ceremony.excluded = [];
  ceremony.pool = [];
  ceremony.excel.bytes = null;
  if (ceremony.exclusion) ceremony.exclusion.bytes = null;
  ceremony.results = [];
  ceremony.proof = null;
  ceremony.purgedAt = now;
  return kept;
}

function sweep(state, now) {
  const limit = now - state.retentionDays * 24 * 60 * 60 * 1000;
  const next = { ...state, archive: state.archive.slice(), tombstones: state.tombstones.slice() };
  if (next.ceremony && next.ceremony.createdAt < limit && !next.ceremony.purgedAt) {
    next.archive.push(wipe(next.ceremony, now));
    next.tombstones.push(tombstone(next.ceremony, now));
    next.ceremony = null;
  }
  return next;
}

function publicSession(ceremony) {
  return {
    record: {
      algorithm: ceremony.proof.algorithm,
      provider: ceremony.proof.provider,
      listHash: ceremony.proof.listHash,
      announcedRound: ceremony.proof.announcedRound,
      round: ceremony.proof.round,
      excelSha256: ceremony.proof.excelSha256,
      prizes: ceremony.proof.prizes
    },
    results: ceremony.proof.results,
    pool: ceremony.pool || [],
    excluded: [],
    yedekler: ceremony.yedekler || []
  };
}

// Bir ödülü şu an elinde tutanlar: asıl kazananlar, gelmeyenin yerine çekilen yedeklerle değiştirilmiş.
function holdersOf(ceremony, index) {
  const prize = ceremony.proof.results[index];
  const holders = prize.winners.map(winner => ({ name: winner.name, label: winner.label, prize: winner.prize }));
  for (const entry of ceremony.yedekler || []) {
    if (entry.prize !== index) continue;
    const slot = holders.findIndex(holder => holder.label === entry.yerine);
    if (slot >= 0) holders[slot] = { name: entry.yedek.name, label: entry.yedek.label, prize: holders[slot].prize };
  }
  return holders;
}

// Yedek talihli havuzu: çekiliş havuzundan bütün asıl kazananlar (henüz açılmamış ödüller dahil)
// ve daha önce çekilen bütün yedekler çıkarılır. Bir kişi en fazla bir kez kazanır.
function reservePool(ceremony) {
  const taken = new Set();
  for (const prize of ceremony.proof.results) for (const winner of prize.winners) { taken.add(winner.name); taken.add(winner.label); }
  for (const entry of ceremony.yedekler || []) { taken.add(entry.yedek.name); taken.add(entry.yedek.label); }
  return (ceremony.pool || []).filter(person => !taken.has(person.name)).map(person => ({ name: person.name }));
}

// Gelmeyen kazananın yerine yedek talihli. Asıl sonuç ve sonuç dosyası değişmez; yedek ayrıca
// kaydedilir ve denetim zincirine (olay tablosu) yazılır. Rastgelelik istekten sonraki yeni drand
// turundan gelir; seçim imzalı çekiliş algoritmasıyla (public-draw) küçültülmüş havuzda yapılır.
async function reserve(state, user, body, latest, nextBeacon) {
  if (!DRAWERS.has(user.role)) throw fail(403, 'Bu hesap yedek talihli çekemez.');
  const ceremony = state.ceremony;
  if (!ceremony || ceremony.status !== 'cekilis' || !ceremony.proof || ceremony.purgedAt) throw fail(409, 'Açık çekiliş yok.');
  const index = Number(body && body.prize);
  if (!Number.isInteger(index) || index < 0 || index >= ceremony.proof.results.length) throw fail(400, 'Ödül seçilmedi.');
  const prize = ceremony.proof.results[index];
  const holders = holdersOf(ceremony, index);
  const absent = holders.find(holder => holder.label === String(body && body.yerine || ''));
  if (!absent) throw fail(409, 'Bu kişi bu ödülün kazananı değil. Ekranı yenileyin.');
  const pool = reservePool(ceremony);
  if (!pool.length) throw fail(409, 'Yedek talihli çekilecek kişi kalmadı.');
  const now = await latest();
  const beacon = await nextBeacon(now.round + 1);
  const title = 'Yedek talihli · ' + prize.title;
  const record = await publicDraw.prepare(pool, [{ title, prize: absent.prize, count: 1 }], beacon);
  const picked = (await publicDraw.winnersFromBeacon(record, beacon))[0].winners[0];
  const entry = {
    no: (ceremony.yedekler || []).length + 1,
    prize: index,
    title: prize.title,
    odul: absent.prize,
    yerine: absent.label,
    yedek: { name: picked.name, label: picked.label },
    havuz: pool.length,
    listHash: record.listHash,
    announcedRound: record.announcedRound,
    round: beacon.round,
    randomness: beacon.randomness,
    signature: beacon.signature || '',
    algorithm: record.algorithm,
    by: user.username,
    at: Date.now()
  };
  ceremony.yedekler = (ceremony.yedekler || []).concat(entry);
  ceremony.denetim = appendEvent(ceremony.denetim, 'yedek', entry, entry.at);
  return state;
}

async function view(user, state, identity) {
  const ceremony = state.ceremony;
  const status = ceremony ? ceremony.status : 'bos';
  const seePeople = PEOPLE.has(user.role);
  const watch = WATCHERS.has(user.role) && ceremony && ceremony.status === 'cekilis' && ceremony.proof && !ceremony.purgedAt;
  return {
    role: user.role,
    display: user.display,
    status,
    excelSha256: ceremony && ceremony.excel ? ceremony.excel.sha256 : null,
    fileName: ceremony && ceremony.excel ? ceremony.excel.fileName : null,
    byteLength: ceremony && ceremony.excel ? ceremony.excel.byteLength : 0,
    sheetProtected: ceremony && ceremony.excel && ceremony.excel.bytes
      ? await sheetProtected(Buffer.from(ceremony.excel.bytes, 'base64'))
      : !!(ceremony && ceremony.excel && ceremony.excel.sheetProtected),
    exclusionSha256: ceremony && ceremony.exclusion ? ceremony.exclusion.sha256 : null,
    count: ceremony ? ceremony.people.length : 0,
    excludedCount: ceremony ? ceremony.excluded.length : 0,
    duplicateCount: ceremony ? ceremony.duplicateCount || 0 : 0,
    listHash: ceremony ? ceremony.listHash : null,
    announcedRound: ceremony ? ceremony.announcedRound : null,
    earlierCeremony: !!(ceremony && ceremony.earlierCeremony),
    round: ceremony ? ceremony.round : null,
    algorithmVersion: identity.algorithmVersion,
    releaseVersion: identity.releaseVersion,
    sourceCommit: identity.sourceCommit,
    approvedBy: ceremony ? ceremony.approvedBy || null : null,
    drawnBy: ceremony ? ceremony.drawnBy || null : null,
    lockedAt: ceremony ? ceremony.lockedAt || null : null,
    approvedAt: ceremony ? ceremony.approvedAt || null : null,
    canUpload: EDITORS.has(user.role) && (!ceremony || ceremony.status === 'taslak'),
    canEditPrizes: EDITORS.has(user.role) && (!ceremony || ceremony.status === 'taslak'),
    canSubmitLock: EDITORS.has(user.role) && !!ceremony && ceremony.status === 'taslak' && drawable(ceremony),
    canApprove: APPROVERS.has(user.role) && !!ceremony && ceremony.status === 'onay_bekliyor' && ceremony.uploadedBy !== user.username && ceremony.lockedBy !== user.username,
    canDraw: DRAWERS.has(user.role) && !!ceremony && ceremony.status === 'kilitli' && ceremony.approvedBy !== user.username,
    canReopen: EDITORS.has(user.role) && !!ceremony && ceremony.status === 'onay_bekliyor',
    canPurge: user.role === 'yonetici' && !!ceremony,
    canSeePeople: seePeople,
    retentionDays: state.retentionDays,
    people: seePeople && ceremony ? ceremony.people : [],
    excluded: seePeople && ceremony ? ceremony.excluded : [],
    prizes: ceremony && ceremony.prizes ? ceremony.prizes : [],
    session: watch ? publicSession(ceremony) : null,
    opened: watch ? ceremony.opened || [] : [],
    cur: watch ? ceremony.cur || 0 : 0
  };
}

async function rememberHash(ceremony) {
  ceremony.listHash = ceremony.prizes && ceremony.prizes.length ? await listOf(ceremony.people, ceremony.excluded, ceremony.prizes) : null;
}

async function putExcel(state, user, file, kind, distinctions) {
  if (!EDITORS.has(user.role)) throw fail(403, 'Bu hesap dosya yükleyemez.');
  if (state.ceremony && (state.ceremony.status === 'kilitli' || state.ceremony.status === 'cekilis')) throw fail(409, 'Kilitten sonra dosya değişmez.');
  if (state.ceremony && state.ceremony.status === 'onay_bekliyor') throw fail(409, 'Onay bekleyen kilit duruyor. Önce düzenlemeye geri alın.');
  const bytes = Buffer.from(file.bytes);
  if (!bytes.length || bytes.length > 8 * 1024 * 1024) throw fail(400, 'Dosya boş ya da 8 MB sınırının üstünde.');
  const digest = sha256(bytes);
  const again = kind !== 'haric' && known(state, digest, null);
  let loaded;
  try { loaded = await peopleFrom(bytes, distinctions); }
  catch (error) {
    if (error.needsDistinction) throw error;
    throw fail(400, error.message);
  }
  const now = Date.now();
  const ceremony = state.ceremony && state.ceremony.status === 'taslak' ? state.ceremony : {
    id: crypto.randomBytes(8).toString('hex'),
    status: 'taslak',
    createdAt: now,
    uploadedBy: user.username,
    prizes: state.ceremony && state.ceremony.prizes ? state.ceremony.prizes : [],
    people: [],
    excluded: [],
    excel: null,
    exclusion: null
  };
  if (kind === 'haric') {
    ceremony.exclusion = { fileName: file.name, sha256: digest, byteLength: bytes.length, bytes: bytes.toString('base64') };
    ceremony.excluded = loaded.people.map((person, index) => ({ id: index + 1, ...person }));
    ceremony.exclusionDistinctions = loaded.distinctions;
  } else {
    ceremony.excel = { fileName: file.name, sha256: digest, byteLength: bytes.length, sheetProtected: await sheetProtected(bytes), bytes: bytes.toString('base64') };
    ceremony.people = loaded.people.map((person, index) => ({ id: index + 1, ...person }));
    ceremony.distinctions = loaded.distinctions;
    ceremony.duplicateCount = loaded.distinctions.length;
    ceremony.uploadedBy = user.username;
    ceremony.earlierCeremony = again;
    ceremony.status = 'taslak';
    ceremony.announcedRound = null;
    ceremony.approvedBy = null;
  }
  await rememberHash(ceremony);
  return { ...state, ceremony };
}

async function setPrizes(state, user, prizes) {
  if (!state.ceremony || !state.ceremony.excel) throw fail(400, 'Önce kilitli Excel dosyasını yükleyin.');
  if (!state.ceremony || state.ceremony.status !== 'taslak') throw fail(409, 'Ödüller yalnız kilit gönderilmeden önce değişir.');
  if (!EDITORS.has(user.role)) throw fail(403, 'Bu hesap ödül değiştiremez.');
  state.ceremony.prizes = cleanPrizes(prizes);
  await rememberHash(state.ceremony);
  if (known(state, state.ceremony.excel.sha256, state.ceremony.listHash)) state.ceremony.earlierCeremony = true;
  return state;
}

function submitLock(state, user) {
  if (!EDITORS.has(user.role)) throw fail(403, 'Bu hesap kilide gönderemez.');
  const ceremony = state.ceremony;
  if (!ceremony || !ceremony.excel) throw fail(400, 'Önce kilitli Excel dosyasını yükleyin.');
  if (ceremony.status !== 'taslak') throw fail(409, 'Dosya bu durumda kilide gönderilemez.');
  if (!ceremony.prizes || !ceremony.prizes.length || !ceremony.listHash) throw fail(400, 'Önce ödülleri kaydedin.');
  assertDrawable(ceremony);
  ceremony.status = 'onay_bekliyor';
  ceremony.uploadedBy = ceremony.uploadedBy || user.username;
  ceremony.lockedBy = user.username;
  ceremony.lockedAt = Date.now();
  ceremony.denetim = appendEvent(ceremony.denetim, 'kilit', {
    excelSha256: ceremony.excel.sha256,
    listHash: ceremony.listHash,
    exclusionSha256: ceremony.exclusion ? ceremony.exclusion.sha256 : null,
    uploadedBy: ceremony.uploadedBy,
    lockedBy: ceremony.lockedBy
  }, ceremony.lockedAt);
  return state;
}

async function approve(state, user, latest) {
  if (!APPROVERS.has(user.role)) throw fail(403, 'Bu hesap kilit onaylayamaz.');
  const ceremony = state.ceremony;
  if (!ceremony || ceremony.status !== 'onay_bekliyor') throw fail(409, 'Onay bekleyen kilit yok.');
  if (ceremony.uploadedBy === user.username || ceremony.lockedBy === user.username) throw fail(403, 'Dosyayı hazırlayan kişi kendi kilidini onaylayamaz.');
  assertDrawable(ceremony);
  const beacon = await latest();
  ceremony.announcedRound = beacon.round;
  ceremony.announcedRandomness = beacon.randomness;
  ceremony.approvedBy = user.username;
  ceremony.approvedAt = Date.now();
  ceremony.status = 'kilitli';
  await rememberHash(ceremony);
  ceremony.denetim = appendEvent(ceremony.denetim, 'onay', {
    excelSha256: ceremony.excel.sha256,
    listHash: ceremony.listHash,
    exclusionSha256: ceremony.exclusion ? ceremony.exclusion.sha256 : null,
    announcedRound: ceremony.announcedRound,
    approvedBy: ceremony.approvedBy,
    uploadedBy: ceremony.uploadedBy,
    lockedBy: ceremony.lockedBy || ceremony.uploadedBy
  }, ceremony.approvedAt);
  if (known(state, ceremony.excel.sha256, ceremony.listHash)) ceremony.earlierCeremony = true;
  return state;
}

function reopen(state, user) {
  if (!EDITORS.has(user.role)) throw fail(403, 'Bu hesap kilidi geri alamaz.');
  if (!state.ceremony || state.ceremony.status !== 'onay_bekliyor') throw fail(409, 'Geri alınacak onay bekleyen kilit yok.');
  state.ceremony.status = 'taslak';
  state.ceremony.announcedRound = null;
  state.ceremony.approvedBy = null;
  state.ceremony.denetim = appendEvent(state.ceremony.denetim, 'geri', { by: user.username }, Date.now());
  return state;
}

function release(state, user) {
  if (!(user.role === 'yonetici' || (user.role === 'onaylayan' && state.ceremony && state.ceremony.approvedBy === user.username))) throw fail(403, 'Kilidi onaylayan veya yönetici çözer.');
  if (!state.ceremony || state.ceremony.status !== 'kilitli') throw fail(409, 'Çözülecek kilit yok.');
  state.ceremony.status = 'taslak';
  state.ceremony.announcedRound = null;
  state.ceremony.approvedBy = null;
  state.ceremony.denetim = appendEvent(state.ceremony.denetim, 'cozum', { by: user.username }, Date.now());
  return state;
}

async function draw(state, user, nextBeacon, identity, meta) {
  if (!DRAWERS.has(user.role)) throw fail(403, 'Bu hesap çekilişi başlatamaz.');
  const ceremony = state.ceremony;
  if (!ceremony || ceremony.status !== 'kilitli') throw fail(409, 'Çekiliş, başka bir kişinin kilit onayından sonra başlar.');
  if (ceremony.approvedBy === user.username) throw fail(403, 'Kilidi onaylayan kişi çekilişi başlatamaz.');
  if (!Number.isSafeInteger(ceremony.announcedRound)) throw fail(409, 'Duyurulan tur yok.');
  assertDrawable(ceremony);
  if (known(state, ceremony.excel.sha256, ceremony.listHash)) ceremony.earlierCeremony = true;
  if (!Array.isArray(ceremony.denetim) || !ceremony.denetim.some(event => event.tur === 'onay')) {
    const approvedAt = ceremony.approvedAt || Date.now();
    const lockedAt = ceremony.lockedAt && ceremony.lockedAt <= approvedAt ? ceremony.lockedAt : approvedAt;
    const body = {
      excelSha256: ceremony.excel.sha256,
      listHash: ceremony.listHash,
      exclusionSha256: ceremony.exclusion ? ceremony.exclusion.sha256 : null,
      uploadedBy: ceremony.uploadedBy,
      lockedBy: ceremony.lockedBy || ceremony.uploadedBy
    };
    ceremony.denetim = appendEvent(ceremony.denetim, 'kilit', body, lockedAt);
    ceremony.denetim = appendEvent(ceremony.denetim, 'onay', { ...body, announcedRound: ceremony.announcedRound, approvedBy: ceremony.approvedBy }, approvedAt);
  }
  const beacon = await nextBeacon(ceremony.announcedRound + 1);
  let session;
  try { session = await createSession(ceremony.people, ceremony.excluded, ceremony.prizes, beacon); }
  catch (error) {
    if (/kimse kalmadı|kazanan sayısından az/.test(error.message || '')) throw fail(409, error.message);
    throw error;
  }
  if (session.record.listHash !== ceremony.listHash || session.record.announcedRound !== ceremony.announcedRound || session.record.round !== ceremony.announcedRound + 1) {
    throw fail(409, 'Kayıt kilitlenen listeyle aynı değil.');
  }
  ceremony.status = 'cekilis';
  ceremony.drawnBy = user.username;
  ceremony.drawnAt = Date.now();
  ceremony.denetim = appendEvent(ceremony.denetim, 'cekilis', {
    excelSha256: ceremony.excel.sha256,
    listHash: ceremony.listHash,
    announcedRound: ceremony.announcedRound,
    round: beacon.round,
    randomness: beacon.randomness,
    signature: beacon.signature || '',
    drawnBy: ceremony.drawnBy,
    approvedBy: ceremony.approvedBy
  }, ceremony.drawnAt);
  ceremony.round = beacon.round;
  ceremony.randomness = beacon.randomness;
  ceremony.signature = beacon.signature;
  ceremony.pool = session.pool.map(person => ({ name: person.name }));
  ceremony.opened = session.results.map(() => 0);
  ceremony.cur = 0;
  if (ceremony.excel.bytes) ceremony.excel.sheetProtected = await sheetProtected(Buffer.from(ceremony.excel.bytes, 'base64'));
  ceremony.proof = {
    ...(meta && meta.cekilis ? { cekilis: { id: String(meta.cekilis.id), ad: String(meta.cekilis.ad) } } : {}),
    algorithm: identity.algorithmVersion,
    releaseVersion: identity.releaseVersion,
    sourceCommit: identity.sourceCommit,
    provider: session.record.provider,
    excelFileName: ceremony.excel.fileName,
    excelSha256: ceremony.excel.sha256,
    excelBytes: ceremony.excel.byteLength,
    sheetProtected: ceremony.excel.sheetProtected,
    exclusionFileName: ceremony.exclusion ? ceremony.exclusion.fileName : null,
    exclusionSha256: ceremony.exclusion ? ceremony.exclusion.sha256 : null,
    listHash: session.record.listHash,
    announcedRound: session.record.announcedRound,
    earlierCeremony: !!ceremony.earlierCeremony,
    round: session.record.round,
    randomness: beacon.randomness,
    signature: beacon.signature || '',
    lockedBy: ceremony.lockedBy || ceremony.uploadedBy,
    lockedAt: ceremony.lockedAt,
    approvedBy: ceremony.approvedBy,
    approvedAt: ceremony.approvedAt,
    drawnBy: ceremony.drawnBy,
    drawnAt: ceremony.drawnAt,
    publishedAt: ceremony.drawnAt,
    kaynak: {
      algorithmVersion: identity.algorithmVersion,
      releaseVersion: identity.releaseVersion,
      sourceCommit: identity.sourceCommit,
      publicKey: identity.release.publicKey,
      signature: identity.release.signature,
      files: identity.release.manifest.files
    },
    distinctions: ceremony.distinctions || [],
    exclusionDistinctions: ceremony.exclusionDistinctions || [],
    prizes: session.record.prizes,
    results: session.results.map(prize => ({
      title: prize.title,
      prize: prize.prize,
      count: prize.count,
      slots: prize.slots || null,
      winners: prize.winners.map(winner => ({ name: winner.name, label: winner.label, prize: winner.prize }))
    }))
  };
  ceremony.denetim = appendEvent(ceremony.denetim, 'yayin', { proofSha256: proofSha256(ceremony.proof) }, ceremony.drawnAt);
  ceremony.proof.denetim = ceremony.denetim;
  return state;
}

function progress(state, user, body) {
  if (!WATCHERS.has(user.role) && user.role !== 'denetci') throw fail(403, 'Sahne ilerlemesi bu hesaba açık değil.');
  if (!state.ceremony || state.ceremony.status !== 'cekilis') throw fail(409, 'Açık çekiliş yok.');
  if (user.role === 'izleyici' || user.role === 'denetci') return state;
  const opened = Array.isArray(body.opened) ? body.opened.map(value => Math.max(0, Number(value) || 0)) : state.ceremony.opened;
  state.ceremony.opened = opened;
  state.ceremony.cur = Math.max(0, Number(body.cur) || 0);
  return state;
}

async function clearExclusion(state, user) {
  if (!EDITORS.has(user.role)) throw fail(403, 'Bu hesap hariç listeyi kaldıramaz.');
  if (!state.ceremony || state.ceremony.status !== 'taslak') throw fail(409, 'Hariç liste bu durumda değişmez.');
  state.ceremony.exclusion = null;
  state.ceremony.excluded = [];
  await rememberHash(state.ceremony);
  return state;
}

function clearDraft(state, user) {
  if (!EDITORS.has(user.role)) throw fail(403, 'Bu hesap listeyi kaldıramaz.');
  if (!state.ceremony) return state;
  if (state.ceremony.status === 'kilitli' || state.ceremony.status === 'cekilis') throw fail(409, 'Kilitli kayıt buradan silinmez.');
  return { ...state, ceremony: null };
}

function purge(state, user, now) {
  if (user.role !== 'yonetici') throw fail(403, 'Kaydı yalnız yönetici siler.');
  if (!state.ceremony) return state;
  const ceremony = state.ceremony;
  const next = { ...state, archive: state.archive.slice(), tombstones: state.tombstones.slice(), ceremony: null };
  if (ceremony.status === 'kilitli' || ceremony.status === 'cekilis') {
    next.archive.push(wipe({ ...ceremony, excel: { ...ceremony.excel }, exclusion: ceremony.exclusion }, now));
    next.tombstones.push(tombstone(ceremony, now));
  }
  return next;
}

function setRetention(state, user, days) {
  if (user.role !== 'yonetici') throw fail(403, 'Saklama süresini yalnız yönetici değiştirir.');
  const value = Number(days);
  if (!Number.isInteger(value) || value < 1 || value > 3650) throw fail(400, 'Saklama süresi 1 ile 3650 gün arasında olmalı.');
  return { ...state, retentionDays: value };
}

function noteAccess(state, user, action) {
  const access = state.access.concat({ at: Date.now(), username: user.username, role: user.role, action }).slice(-200);
  return { ...state, access };
}

function identityOrThrow(root) {
  return kimlikMod.readIdentity(root);
}

module.exports = {
  fail, view, sweep, putExcel, setPrizes, submitLock, approve, reopen, release, draw, progress,
  clearDraft, clearExclusion, purge, setRetention, noteAccess, publicSession, identityOrThrow, known,
  reserve, reservePool, holdersOf
};
