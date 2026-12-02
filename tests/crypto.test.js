import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newKeyPair, seal, open, pack, unpack } from '../src/crypto.js';

test('chacun ne déchiffre que son message, et tous ont la même taille', async () => {
  const [a, b] = await Promise.all([newKeyPair(), newKeyPair()]);
  const { eph, cts } = await seal([
    { pub: a.pub, info: 'ev|1|Alice', data: { to: 'Bo' } },
    { pub: b.pub, info: 'ev|1|Bruno', data: { to: 'Maximilien', w: 'Un livre de cuisine' } },
  ]);
  assert.equal(cts[0].length, cts[1].length, 'la longueur ne trahit pas le prénom');
  assert.deepEqual(await open(a.priv, eph, cts[0], 'ev|1|Alice'), { to: 'Bo' });
  assert.equal((await open(b.priv, eph, cts[1], 'ev|1|Bruno')).to, 'Maximilien');
  await assert.rejects(open(a.priv, eph, cts[1], 'ev|1|Bruno'), 'la clé d’Alice n’ouvre pas le message de Bruno');
  await assert.rejects(open(a.priv, eph, cts[0], 'ev|2|Alice'), 'un message ne se rejoue pas dans un autre tirage');
});

test('pack/unpack conserve les accents', () => {
  const o = { n: 'Chloé', w: 'Thé & café ☕' };
  assert.deepEqual(unpack(pack(o)), o);
});

test('mode mail : chaque lien ne déchiffre que sa propre attribution', async () => {
  const { lockLinks, unlockLink } = await import('../src/crypto.js');
  const [a, b] = await lockLinks([{ g: 'Alice', to: 'Bo' }, { g: 'Bruno', to: 'Maximilien' }]);
  assert.equal(a.length, b.length, 'tous les liens ont la même longueur');
  assert.deepEqual(await unlockLink(a), { g: 'Alice', to: 'Bo' });
  assert.equal((await unlockLink(b)).to, 'Maximilien');
  const [ctA, keyA] = a.split('.'), [ctB] = b.split('.');
  await assert.rejects(unlockLink(`${ctB}.${keyA}`), 'la clé du lien d’Alice n’ouvre pas celui de Bruno');
  await assert.rejects(unlockLink(`${ctA.slice(0, -2)}AA.${keyA}`), 'un lien modifié est refusé');
  await assert.rejects(unlockLink(ctA), 'sans la clé, rien');
});
