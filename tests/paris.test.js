import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parisToIso, isoToParis, dayLabel, hourLabel, whenLabel } from '../src/lib/paris.js';

test('heure de Paris -> UTC : hiver (+1 h) et été (+2 h)', () => {
  assert.equal(parisToIso('2026-12-12', '08:00'), '2026-12-12T07:00:00.000Z');
  assert.equal(parisToIso('2026-12-24', '00:00'), '2026-12-23T23:00:00.000Z');
  assert.equal(parisToIso('2026-07-01', '12:30'), '2026-07-01T10:30:00.000Z');
});

test('jours de changement d’heure', () => {
  // 29 mars 2026 : 2 h -> 3 h. 1 h 30 existe encore en heure d'hiver ; 3 h 30 est en heure d'été.
  assert.equal(parisToIso('2026-03-29', '01:30'), '2026-03-29T00:30:00.000Z');
  assert.equal(parisToIso('2026-03-29', '03:30'), '2026-03-29T01:30:00.000Z');
  // 25 octobre 2026 : 3 h -> 2 h. 4 h est en heure d'hiver.
  assert.equal(parisToIso('2026-10-25', '04:00'), '2026-10-25T03:00:00.000Z');
});

test('saisies invalides : null', () => {
  assert.equal(parisToIso('', '08:00'), null);
  assert.equal(parisToIso('2026-11-31', '08:00'), null);
  assert.equal(parisToIso('2026-12-12', '25:00'), null);
  assert.equal(parisToIso('12/12/2026', '08:00'), null);
});

test('UTC -> champs de formulaire en heure de Paris, aller-retour', () => {
  assert.deepEqual(isoToParis('2026-12-12T07:00:00.000Z'), { date: '2026-12-12', time: '08:00' });
  assert.deepEqual(isoToParis('2026-12-23T23:30:00Z'), { date: '2026-12-24', time: '00:30' });
  for (const [d, t] of [['2026-12-01', '00:00'], ['2026-12-24', '18:45'], ['2026-06-21', '23:59']]) {
    assert.deepEqual(isoToParis(parisToIso(d, t)), { date: d, time: t });
  }
});

test('étiquettes françaises', () => {
  assert.equal(dayLabel('2026-12-12T07:00:00Z'), '12 déc.');
  assert.equal(hourLabel('2026-12-12T07:00:00Z'), '8 h');
  assert.equal(hourLabel('2026-12-12T07:30:00Z'), '8 h 30');
  assert.equal(whenLabel('2026-12-12T07:00:00Z'), 'samedi 12 décembre à 8 h');
});
