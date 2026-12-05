import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GIFT_VARIANTS, giftSvg, giftFor } from '../src/decor/gifts.js';

test('au moins six paquets différents', () => {
  assert.ok(GIFT_VARIANTS.length >= 6);
  const drawings = GIFT_VARIANTS.map((v) => giftSvg(v).replace(/ncg\d+/g, 'id'));
  assert.equal(new Set(drawings).size, GIFT_VARIANTS.length);
});

test('svg autonome, décoratif par défaut, sans attribut style (CSP)', () => {
  for (const v of GIFT_VARIANTS) {
    const svg = giftSvg(v, { size: 64 });
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 100 100" width="64" height="64"/);
    assert.match(svg, /aria-hidden="true"/);
    assert.doesNotMatch(svg, /style=/);
  }
});

test('libellé échappé et rôle image', () => {
  const svg = giftSvg('kraft', { label: 'Paquet <du> 5 "décembre"' });
  assert.match(svg, /role="img" aria-label="Paquet &#60;du&#62; 5 &#34;décembre&#34;"/);
  assert.doesNotMatch(svg, /aria-hidden/);
});

test('id de motifs uniques à chaque appel, variante inconnue = classique', () => {
  const ids = (s) => [...s.matchAll(/id="(ncg\d+)"/g)].map((m) => m[1]);
  assert.notDeepEqual(ids(giftSvg('pois')), ids(giftSvg('pois')));
  assert.match(giftSvg('inconnue'), /gift--classique/);
});

test('giftFor : variante stable pour tout entier', () => {
  assert.equal(giftFor(0), GIFT_VARIANTS[0]);
  assert.equal(giftFor(GIFT_VARIANTS.length + 2), GIFT_VARIANTS[2]);
  assert.equal(giftFor(-1), GIFT_VARIANTS.at(-1));
});
