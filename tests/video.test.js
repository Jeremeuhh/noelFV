import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkVideo, videoFilename, videoPath, megabytes, MAX_VIDEO } from '../src/lib/video.js';

const file = (name, type, size) => ({ name, type, size });

test('vidéo : MP4 et MOV acceptés, type déduit de l’extension si le navigateur ne le donne pas', () => {
  assert.deepEqual(checkVideo(file('a.mp4', 'video/mp4', 1000)), { type: 'video/mp4' });
  assert.deepEqual(checkVideo(file('IMG_0001.MOV', 'video/quicktime', 1000)), { type: 'video/quicktime' });
  assert.deepEqual(checkVideo(file('IMG_0001.MOV', '', 1000)), { type: 'video/quicktime' });
  assert.deepEqual(checkVideo(file('clip.m4v', '', 1000)), { type: 'video/mp4' });
});

test('vidéo : refus au-delà de 50 Mo, avec l’aide HandBrake', () => {
  assert.deepEqual(checkVideo(file('a.mp4', 'video/mp4', MAX_VIDEO)), { type: 'video/mp4' });
  const { error } = checkVideo(file('a.mp4', 'video/mp4', MAX_VIDEO + 1));
  assert.match(error, /50 Mo/);
  assert.match(error, /HandBrake/);
  assert.match(checkVideo(file('a.mp4', 'video/mp4', 82 * 1048576)).error, /82 Mo/);
});

test('vidéo : autres formats et fichier vide refusés', () => {
  assert.match(checkVideo(file('film.avi', 'video/x-msvideo', 1000)).error, /MP4 ou MOV/);
  assert.match(checkVideo(file('photo.jpg', 'image/jpeg', 1000)).error, /MP4 ou MOV/);
  assert.match(checkVideo(file('a.mp4', 'video/mp4', 0)).error, /vide/);
});

test('vidéo : chemin imposé par la base et nom de fichier lisible', () => {
  assert.equal(videoPath('e1', 'u1'), 'e1/u1.mp4');
  assert.equal(videoFilename('Noël canadien 2026 !'), 'noel-canadien-2026.mp4');
  assert.equal(videoFilename('***'), 'video-noel.mp4');
});

test('vidéo : taille lisible', () => {
  assert.equal(megabytes(18_112), '18 Ko');
  assert.equal(megabytes(12.34 * 1_048_576), '12,3 Mo');
});
