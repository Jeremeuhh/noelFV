import { test } from 'node:test';
import assert from 'node:assert/strict';
import { message } from '../src/lib/errors.js';
import { revealed, fmtMoney, clean, cleanText, toLocalInput, fromLocalInput } from '../src/lib/dom.js';

test('erreurs : codes Auth traduits', () => {
  assert.equal(message({ code: 'invalid_credentials' }), 'Email ou mot de passe incorrect.');
  assert.match(message({ code: 'email_not_confirmed' }), /pas encore confirmée/);
});

test('erreurs : messages des RPC repris, refus de droits reformulés', () => {
  assert.equal(message({ code: '22023', message: 'Tirage invalide : quelqu’un se tire lui-même.' }), 'Tirage invalide : quelqu’un se tire lui-même.');
  assert.equal(message({ code: '42501', message: 'permission denied for table assignments' }), 'Action réservée à l’organisateur.');
  assert.match(message({ code: 'XX000', message: 'boom' }), /mal passé/);
  assert.equal(message(null), '');
});

test('ouverture : tirage fait et date passée', () => {
  const now = new Date('2026-12-24T18:00:00Z');
  assert.equal(revealed({ status: 'drawn', reveal_at: null }, now), true);
  assert.equal(revealed({ status: 'drawn', reveal_at: '2026-12-24T17:00:00Z' }, now), true);
  assert.equal(revealed({ status: 'drawn', reveal_at: '2026-12-25T00:00:00Z' }, now), false);
  assert.equal(revealed({ status: 'locked', reveal_at: null }, now), false);
});

test('formats : budget et saisies bornées', () => {
  assert.match(fmtMoney(30), /^30\s€$/);
  assert.match(fmtMoney('12.5'), /^12,50\s€$/);
  assert.equal(fmtMoney(null), '');
  assert.equal(clean('  Chloé  ', 3), 'Chl');
  assert.equal(clean(42, 10), '');
});

test('dates : aller-retour datetime-local <-> timestamptz', () => {
  const iso = fromLocalInput('2026-12-24T18:00');
  assert.equal(new Date(iso).getHours(), 18);
  assert.equal(toLocalInput(iso), '2026-12-24T18:00');
  assert.equal(toLocalInput(null), '');
  assert.equal(fromLocalInput(''), null);
});

test('petit mot d’une case : lignes gardées, fins de ligne unifiées, borne en caractères', () => {
  assert.equal(cleanText('  Bonjour\r\n\r\nà tous  \n', 1000), 'Bonjour\n\nà tous');
  assert.equal(cleanText('   ', 1000), '');
  assert.equal(cleanText(null, 1000), '');
  assert.equal(cleanText('🎄'.repeat(3), 2), '🎄🎄'); // jamais un emoji coupé en deux
  assert.equal([...cleanText('é'.repeat(1200), 1000)].length, 1000);
});
