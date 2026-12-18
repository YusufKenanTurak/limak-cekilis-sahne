'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fold } = require('./text');
const roster = require('./roster');

test('Türkçe büyük harf aynı kişiye katlanır', () => {
  assert.equal(fold('İĞÜŞÖÇ Ilı'), fold('iğüşöç ili'));
  assert.equal(fold('  Ece   Yılmaz '), 'ece yilmaz');
});

test('Aynı isim ikinci kez eklenmez, sona eklenen ek ayırır', () => {
  const first = roster.addPeople([], [{ firstName: 'Ece', lastName: 'Yılmaz' }]);
  const second = roster.addPeople(first.people, [
    { firstName: 'ece', lastName: 'yılmaz' },
    { firstName: 'Ece', lastName: 'Yılmaz', suffix: 'Nova' }
  ]);
  assert.equal(second.duplicates.length, 1);
  assert.equal(second.added.length, 1);
  assert.equal(second.added[0].name, 'Ece Yılmaz · Nova');
  assert.equal(second.people.length, 2);
});

test('Mükerrer isim ek sorar, aynı ek ve tekil satır reddedilir', () => {
  const incoming = [
    { firstName: 'Ece', lastName: 'Yılmaz', row: 2 },
    { firstName: 'Mert', lastName: 'Kaya', row: 3 },
    { firstName: 'Ece', lastName: 'Yılmaz', row: 4 }
  ];
  const asked = (() => { try { roster.settle(incoming, null); return null; } catch (error) { return error; } })();
  assert.equal(asked.status, 409);
  assert.deepEqual(asked.needsDistinction.map(item => item.row), [2, 4]);
  const settled = roster.settle(incoming, [{ row: 2, suffix: 'Limak' }, { row: 4, suffix: 'Nova' }]);
  assert.deepEqual(settled.people.map(person => person.name).sort(), ['Ece Yılmaz · Limak', 'Ece Yılmaz · Nova', 'Mert Kaya']);
  assert.equal(settled.duplicates.length, 0);
  assert.throws(() => roster.settle(incoming, [{ row: 2, suffix: 'Limak' }, { row: 4, suffix: 'Limak' }]), /hâlâ aynı isim/);
  assert.throws(() => roster.settle(incoming, [{ row: 2, suffix: 'Limak' }, { row: 3, suffix: 'Nova' }, { row: 4, suffix: 'Atlas' }]), /Tekil satır/);
  assert.throws(() => roster.settle(incoming, [{ row: 2, suffix: 'Limak' }]), /gerekli/);
  const unique = roster.settle([{ firstName: 'Ayşe', lastName: 'Yılmaz', row: 2 }], null);
  assert.equal(unique.people[0].name, 'Ayşe Yılmaz');
  assert.deepEqual(unique.distinctions, []);
});

test('Eksik isim eklenemez, boş ek yok sayılır', () => {
  assert.throws(() => roster.personFrom('Ece', ''), /Geçersiz/);
  assert.equal(roster.personFrom('Ece', 'Yılmaz', '').name, 'Ece Yılmaz');
  assert.equal(roster.personFrom('Ece', 'Yılmaz', '   ').name, 'Ece Yılmaz');
});

test('Hariç liste eşleşeni havuzdan çıkarır', () => {
  const people = [
    { id: 1, ...roster.personFrom('Ece', 'Yılmaz') },
    { id: 2, ...roster.personFrom('Mert', 'Kaya') },
    { id: 3, ...roster.personFrom('Ali', 'Demir') }
  ];
  const excluded = [roster.personFrom('ECE', 'YILMAZ')];
  const pool = roster.eligible(people, excluded);
  assert.deepEqual(pool.map(person => person.id), [2, 3]);
  assert.deepEqual(roster.eligible(people, []).map(person => person.id), [1, 2, 3]);
});

test('Arama katlanmış isimde çalışır, kişi silinir', () => {
  const people = [
    { id: 7, ...roster.personFrom('Selin', 'Koç', 'Limak') },
    { id: 8, ...roster.personFrom('Can', 'Aksoy') }
  ];
  assert.equal(people[0].name, 'Selin Koç · Limak');
  assert.deepEqual(people.filter(person => roster.matches(person, 'koç')).map(person => person.id), [7]);
  assert.equal(people.filter(person => roster.matches(person, '')).length, 2);
  const removed = roster.removePerson(people, 7);
  assert.equal(removed.removed.name, 'Selin Koç · Limak');
  assert.deepEqual(removed.people.map(person => person.id), [8]);
  assert.throws(() => roster.removePerson(people, 99), /bulunamadı/);
});
