// Génère la vidéo de démo (mire ffmpeg « testsrc » et un bip) et son affiche, dans media/ (ignoré par git).
// Usage : node src/booster/demo/make-media.mjs [--force]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('./media/', import.meta.url));
const video = `${dir}demo.mp4`;
const poster = `${dir}poster.jpg`;
const force = process.argv.includes('--force');

mkdirSync(dir, { recursive: true });
const ffmpeg = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });

if (force || !existsSync(video)) {
  ffmpeg([
    '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25:duration=6',
    '-f', 'lavfi', '-i', 'sine=frequency=523:duration=6',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '64k', '-shortest', '-movflags', '+faststart',
    video,
  ]);
}
if (force || !existsSync(poster)) {
  ffmpeg(['-ss', '2', '-i', video, '-frames:v', '1', '-q:v', '5', poster]);
}
console.log(`Vidéo : ${video} (${Math.round(statSync(video).size / 1024)} Ko)`);
console.log(`Affiche : ${poster} (${Math.round(statSync(poster).size / 1024)} Ko)`);
