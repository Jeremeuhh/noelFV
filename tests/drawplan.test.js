import { test } from 'node:test';
import assert from 'node:assert/strict';
import { constraints, planDraw, householdKey } from '../src/lib/drawplan.js';
import { DrawError } from '../src/draw.js';

const people = [
  { user_id: 'b', name: 'Bruno', household: 'Famille Martin' },
  { user_id: 'c', name: 'Chloé', household: ' famille martin ' },
  { user_id: 'd', name: 'David', household: null },
  { user_id: 'e', name: 'Emma', household: '' },
  { user_id: 'f', name: 'Fanny', household: 'Dupont' },
];
const exclusions = [{ giver_id: 'e', receiver_id: 'b' }, { giver_id: 'z', receiver_id: 'b' }];

test('foyer : comparé sans casse ni espaces, vide ignoré', () => {
  assert.equal(householdKey(' Famille MARTIN '), 'famille martin');
  assert.equal(householdKey(null), '');
});

test('contraintes : foyers dans les deux sens, exclusions orientées, inconnus ignorés', () => {
  const { names, excl } = constraints(people, exclusions);
  assert.deepEqual(names, ['Bruno', 'Chloé', 'David', 'Emma', 'Fanny']);
  assert.deepEqual(excl, [[0, 1], [1, 0], [3, 0]]);
});

test('tirage : chaque paire respecte foyers et exclusions (200 tirages)', () => {
  for (let k = 0; k < 200; k++) {
    const { pairs } = planDraw(people, exclusions);
    assert.equal(pairs.length, people.length);
    assert.deepEqual(pairs.map((p) => p.giver_id).sort(), ['b', 'c', 'd', 'e', 'f']);
    assert.deepEqual(pairs.map((p) => p.receiver_id).sort(), ['b', 'c', 'd', 'e', 'f']);
    for (const { giver_id: g, receiver_id: r } of pairs) {
      assert.notEqual(g, r);
      assert.ok(!['b>c', 'c>b', 'e>b'].includes(`${g}>${r}`), `${g}>${r}`);
    }
  }
});

test('tirage impossible : erreur lisible', () => {
  const same = ['a', 'b', 'c'].map((id) => ({ user_id: id, name: id.toUpperCase(), household: 'Même' }));
  assert.throws(() => planDraw(same), DrawError);
});
