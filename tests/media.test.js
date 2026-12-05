import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, scaleTo, mediaPath, posterPath, mediaFilename, extFor } from '../src/lib/media.js';

const file = (name, type, size = 1000) => ({ name, type, size });

test('classify : photos, vidéos, HEIC, refus', () => {
  assert.deepEqual(classify(file('a.jpg', 'image/jpeg')), { kind: 'image', mime: 'image/jpeg' });
  assert.deepEqual(classify(file('a.WEBP', '')), { kind: 'image', mime: 'image/webp' });
  assert.deepEqual(classify(file('a.gif', 'image/gif')), { kind: 'image', mime: 'image/gif' });
  assert.deepEqual(classify(file('IMG_1.HEIC', '')), { kind: 'image', mime: 'image/heic', heic: true });
  assert.deepEqual(classify(file('IMG_1.heic', 'image/heic')), { kind: 'image', mime: 'image/heic', heic: true });
  assert.deepEqual(classify(file('film.mov', 'video/quicktime')), { kind: 'video', mime: 'video/quicktime' });
  assert.deepEqual(classify(file('film.mp4', 'application/octet-stream')), { kind: 'video', mime: 'video/mp4' });
  assert.match(classify(file('film.avi', 'video/x-msvideo')).error, /ni une photo .* ni une vidéo/);
  assert.match(classify(file('gros.mp4', 'video/mp4', 60_000_000)).error, /maximum est 50 Mo.*HandBrake/);
  assert.match(classify(file('vide.jpg', 'image/jpeg', 0)).error, /est vide/);
});

test('scaleTo : grand côté à 2560 px au plus, jamais agrandi', () => {
  assert.deepEqual(scaleTo(4032, 3024), { width: 2560, height: 1920 });
  assert.deepEqual(scaleTo(3024, 4032), { width: 1920, height: 2560 });
  assert.deepEqual(scaleTo(800, 600), { width: 800, height: 600 });
  assert.deepEqual(scaleTo(1920, 1080, 1280), { width: 1280, height: 720 });
});

test('chemins Storage et noms de fichier', () => {
  assert.equal(mediaPath('e', 'i', 'm', 'image/webp'), 'e/advent/i/m.webp');
  assert.equal(mediaPath('e', 'i', 'm', 'video/quicktime'), 'e/advent/i/m.mov');
  assert.equal(posterPath('e', 'i', 'm'), 'e/advent/i/m-poster.jpg');
  assert.equal(extFor('image/jpeg'), 'jpg');
  assert.equal(mediaFilename('Noël canadien · 12 déc.', 2, 'image/jpeg'), 'noel-canadien-12-dec-2.jpg');
  assert.equal(mediaFilename('', 1, 'video/mp4'), 'noel-1.mp4');
});
