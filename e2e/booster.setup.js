// Avant les tests du booster : génère la vidéo de démo si elle manque (ffmpeg requis).
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export default function setup() {
  const script = fileURLToPath(new URL('../src/booster/demo/make-media.mjs', import.meta.url));
  execFileSync(process.execPath, [script], { stdio: 'inherit' });
}
