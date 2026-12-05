// Fabrique src/gift3d/assets/gift.glb : Blender (headless) modélise, anime et exporte,
// puis gltf-transform allège le fichier (dédoublonnage, rééchantillonnage des clips,
// quantification des sommets). Aucune compression qui exigerait un décodeur WASM : le CSP
// du site reste tel quel.
//
//   npm run gift3d:model                 (Blender trouvé seul, ou BLENDER=<chemin>)
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'src/gift3d/assets/gift.glb');
const work = join(process.env.AIBOX_SCRATCH_DIR || tmpdir(), 'gift3d-build');
mkdirSync(work, { recursive: true });
mkdirSync(dirname(out), { recursive: true });

const BLENDER = [
  process.env.BLENDER,
  'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe',
  '/Applications/Blender.app/Contents/MacOS/Blender',
  '/usr/bin/blender',
].find((p) => p && existsSync(p));
if (!BLENDER) throw new Error('Blender introuvable : indique son chemin dans BLENDER.');

const cli = join(root, 'node_modules/@gltf-transform/cli/bin/cli.js');
const step = (name, ...args) => {
  const from = join(work, `${current}.glb`);
  const to = join(work, `${name}.glb`);
  execFileSync(process.execPath, [cli, name, from, to, ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
  current = name;
};

const raw = join(work, 'raw.glb');
execFileSync(BLENDER, ['--background', '--factory-startup', '--python', join(root, 'blender/gift3d.py'), '--', '--out', raw], {
  stdio: ['ignore', 'ignore', 'inherit'],
});
let current = 'raw';
step('dedup');
step('prune', '--keep-attributes', 'true');
step('resample');
step('weld');
// Positions sur 14 bits et normales sur 12 : les reflets du ruban restent lisses.
step('quantize', '--quantize-position', '14', '--quantize-normal', '12', '--quantize-texcoord', '12');
copyFileSync(join(work, `${current}.glb`), out);

const kb = (n) => `${(n / 1024).toFixed(1)} Ko`;
console.log(`Blender : ${BLENDER}`);
console.log(`brut ${kb(statSync(raw).size)} -> ${out} ${kb(statSync(out).size)} (gzip ${kb(gzipSync(readFileSync(out)).length)})`);
