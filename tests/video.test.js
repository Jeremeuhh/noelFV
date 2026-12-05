import { test } from 'node:test';
import assert from 'node:assert/strict';
import { megabytes, MAX_VIDEO } from '../src/lib/video.js';

test('vidéo : taille lisible et limite du bucket', () => {
  assert.equal(megabytes(18_112), '18 Ko');
  assert.equal(megabytes(12.34 * 1_048_576), '12,3 Mo');
  assert.equal(megabytes(MAX_VIDEO), '50 Mo');
});
