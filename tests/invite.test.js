import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALPHABET, newInviteCode, normalizeInvite, inviteLink, inviteMessage, readInvite } from '../src/lib/invite.js';

test('code : 16 caractères non ambigus en blocs de 4', () => {
  for (let i = 0; i < 200; i++) {
    const c = newInviteCode();
    assert.match(c, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
    assert.ok(!/[ILO01]/.test(c), c);
  }
});

test('code : aucun biais modulo (les octets hors limite sont rejetés)', () => {
  // Générateur qui ne renvoie que des octets à rejeter, puis des zéros.
  let calls = 0;
  const random = (n) => new Uint8Array(n).fill(calls++ === 0 ? 255 : 0);
  assert.equal(newInviteCode(random).replace(/-/g, ''), ALPHABET[0].repeat(16));
  assert.equal(calls, 2);
});

test('normalisation : majuscules, sans espaces', () => {
  assert.equal(normalizeInvite(' abcd-efgh \n'), 'ABCD-EFGH');
  assert.equal(normalizeInvite(null), '');
});

test('lien d’invitation : aller-retour par le fragment', () => {
  const link = inviteLink('ABCD-EFGH-JKMN-PQRS', 'https://exemple.test/noelFV/');
  assert.equal(link, 'https://exemple.test/noelFV/inscription.html#invitation=ABCD-EFGH-JKMN-PQRS');
  assert.equal(readInvite(new URL(link).hash), 'ABCD-EFGH-JKMN-PQRS');
  assert.equal(readInvite('#access_token=xyz'), '');
  assert.equal(readInvite(''), '');
});

test('texte de partage : le lien complet après l’accroche', () => {
  const link = inviteLink('ABCD-EFGH-JKMN-PQRS', 'https://jeremeuhh.github.io/noelFV/');
  assert.equal(inviteMessage(link), `🎄 Inscris-toi à notre Noël canadien : ${link}`);
});
