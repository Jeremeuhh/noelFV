import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draw, DrawError } from '../src/draw.js';

const NAMES = ['Alice', 'Bruno', 'Chloé', 'David', 'Emma', 'Farid'];
const sym = (pairs) => pairs.flatMap(([a, b]) => [[a, b], [b, a]]);

function check(names, excl, { to, mutual }) {
  assert.deepEqual([...to].sort((a, b) => a - b), [...names.keys()], 'chacun reçoit exactement un cadeau');
  to.forEach((j, i) => {
    assert.notEqual(i, j, 'personne ne s’offre à soi-même');
    assert.ok(!excl.some(([a, b]) => a === i && b === j), 'exclusion respectée');
    if (!mutual) assert.notEqual(to[j], i, 'pas d’échange réciproque');
  });
}

// Khi² au seuil 0,1 % (approximation de Wilson-Hilferty).
function assertUniform(counts, n) {
  const k = counts.size, e = n / k;
  const chi = [...counts.values()].reduce((s, c) => s + (c - e) ** 2 / e, 0);
  const df = k - 1, z = 3.09;
  const crit = df * (1 - 2 / (9 * df) + z * Math.sqrt(2 / (9 * df))) ** 3;
  assert.ok(chi < crit, `khi² ${chi.toFixed(1)} ≥ ${crit.toFixed(1)} sur ${k} issues`);
}

function histogram(names, excl, runs, opts) {
  const counts = new Map();
  for (let r = 0; r < runs; r++) {
    const res = draw(names, excl, opts);
    check(names, excl, res);
    const key = res.to.join();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

test('dérangement valide, sans réciprocité, sur 1000 tirages', () => {
  for (let r = 0; r < 1000; r++) check(NAMES, [], draw(NAMES));
});

test('toutes tailles de groupe : chacun offre et reçoit une fois, jamais à soi-même', () => {
  for (const n of [3, 4, 5, 7, 10, 13, 20, 30, 60]) {
    const names = Array.from({ length: n }, (_, i) => `P${i}`);
    // Couples (0,1), (2,3)… exclus dans les deux sens, sauf pour 3 où ce serait impossible.
    const excl = n > 3 ? sym(Array.from({ length: Math.floor(n / 2) - 1 }, (_, k) => [2 * k, 2 * k + 1])) : [];
    for (let r = 0; r < 200; r++) {
      check(names, [], draw(names));
      check(names, excl, draw(names, excl));
    }
  }
});

test('exclusions de couples et de foyer respectées', () => {
  const excl = sym([[0, 1], [2, 3], [2, 4], [3, 4]]); // Alice+Bruno, foyer Chloé/David/Emma
  for (let r = 0; r < 1000; r++) check(NAMES, excl, draw(NAMES, excl));
});

test('uniforme : 4 personnes → les 6 cycles possibles sont équiprobables', () => {
  const counts = histogram(NAMES.slice(0, 4), [], 30000);
  assert.equal(counts.size, 6);
  assertUniform(counts, 30000);
});

test('uniforme avec exclusions (5 personnes, un couple)', () => {
  const names = NAMES.slice(0, 5), excl = sym([[0, 1]]);
  const counts = histogram(names, excl, 30000);
  assertUniform(counts, 30000);
});

test('uniforme aussi par la voie de secours (énumération)', () => {
  const names = NAMES.slice(0, 5), excl = sym([[0, 1]]);
  const a = histogram(names, excl, 20000, { tries: 0 });
  const b = histogram(names, excl, 1);
  assert.ok([...b.keys()].every((k) => a.has(k)), 'mêmes issues possibles');
  assertUniform(a, 20000);
});

test('réciprocité acceptée seulement si inévitable', () => {
  // Alice ne peut offrir qu'à Chloé et Chloé qu'à Alice : A↔C forcé.
  const names = NAMES.slice(0, 4);
  const excl = [[0, 1], [0, 3], [2, 1], [2, 3]];
  const res = draw(names, excl);
  assert.equal(res.mutual, true);
  assert.deepEqual(res.to, [2, 3, 0, 1]);
});

test('cas impossibles : message clair', () => {
  assert.throws(() => draw(['Alice', 'Bruno']), DrawError);
  assert.throws(() => draw(NAMES.slice(0, 3), [[0, 1], [0, 2]]), /Alice ne peut offrir à personne/);
  assert.throws(() => draw(NAMES.slice(0, 3), [[1, 0], [2, 0]]), /Personne ne peut offrir à Alice/);
  // Alice et Bruno ne peuvent offrir qu'à Chloé : impossible sans que personne ne soit seul.
  assert.throws(() => draw(NAMES.slice(0, 3), sym([[0, 1]])), /Tirage impossible/);
});
