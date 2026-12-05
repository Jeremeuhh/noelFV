import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GIFT_VARIANTS, giftSvg } from '../src/decor/gifts.js';
import { PAPERS, paperFor, periodOf } from '../src/gift3d/papers.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root));

/** Couleurs posées par la peinture d'une tuile (contexte 2D factice qui note fillStyle et strokeStyle). */
function paintedColors(paper) {
  globalThis.Path2D ??= class {};
  const colors = new Set();
  const ctx = new Proxy({}, {
    get: (target, key) => (key in target ? target[key] : () => {}),
    set: (target, key, value) => {
      if (key === 'fillStyle' || key === 'strokeStyle') colors.add(String(value).toLowerCase());
      target[key] = value;
      return true;
    },
  });
  paper.paint(ctx);
  return colors;
}

test('un papier 3D pour chaque paquet 2D, et rien de plus', () => {
  assert.deepEqual(Object.keys(PAPERS).sort(), [...GIFT_VARIANTS].sort());
  assert.equal(paperFor('inconnue'), PAPERS.classique);
});

test('le papier et le ruban 3D reprennent les couleurs du dessin 2D', () => {
  for (const variant of GIFT_VARIANTS) {
    const svg = giftSvg(variant).toLowerCase();
    const paper = PAPERS[variant];
    assert.ok(svg.includes(paper.ribbon.color.toLowerCase()), `${variant} : ruban ${paper.ribbon.color} absent du 2D`);
    for (const color of paintedColors(paper)) {
      assert.ok(svg.includes(color), `${variant} : couleur ${color} absente du 2D`);
    }
  }
});

test('formes, rubans et tuiles valides', () => {
  for (const [variant, paper] of Object.entries(PAPERS)) {
    assert.ok(['box', 'round'].includes(paper.shape), variant);
    assert.ok(['metal', 'satin', 'twine'].includes(paper.ribbon.kind), variant);
    assert.ok(paper.height >= 0.5 && paper.height <= 1.5, variant);
    for (const p of periodOf(paper)) assert.ok(p > 0 && p < 1, `${variant} : période de motif ${p}`);
  }
});

// --- Modèle Blender exporté (src/gift3d/assets/gift.glb) ---
function glb() {
  const buf = read('src/gift3d/assets/gift.glb');
  assert.equal(buf.toString('ascii', 0, 4), 'glTF');
  assert.equal(buf.readUInt32LE(4), 2);
  const length = buf.readUInt32LE(12);
  assert.equal(buf.toString('ascii', 16, 20), 'JSON');
  return { size: buf.length, json: JSON.parse(buf.toString('utf8', 20, 20 + length)) };
}

test('GLB : moins de 400 Ko, sans texture ni décodeur WASM', () => {
  const { size, json } = glb();
  assert.ok(size < 400 * 1024, `${Math.round(size / 1024)} Ko`);
  assert.deepEqual(json.extensionsUsed ?? [], ['KHR_mesh_quantization']); // ni Draco ni meshopt : pas de 'wasm-unsafe-eval'
  assert.equal(json.images, undefined);
  assert.equal(json.textures, undefined);
});

test('GLB : clips, nœuds et matériaux attendus par le module', () => {
  const { json } = glb();
  assert.deepEqual(json.animations.map((a) => a.name).sort(), ['idle', 'open', 'shake']);
  const scene = read('src/gift3d/scene.js').toString();
  const used = new Set([...scene.matchAll(/node\('(\w+)'\)|\['(\w+)', '[xyz]'\]/g)].map((m) => m[1] ?? m[2]));
  const nodes = new Set(json.nodes.map((n) => n.name));
  for (const name of used) assert.ok(nodes.has(name), `nœud ${name} absent du GLB`);
  const materials = new Set(json.materials.map((m) => m.name));
  for (const name of ['Paper', 'Inside', 'Ribbon', 'Thread', 'Tag', 'Glow', 'Rays', 'Core', 'Sprig', 'Berry']) {
    assert.ok(materials.has(name), `matériau ${name} absent du GLB`);
  }
});

test('GLB : repères de l’ouverture dans les extras de la scène', () => {
  const { json } = glb();
  const meta = json.scenes[json.scene ?? 0].extras?.gift3d;
  assert.ok(meta, 'extras gift3d');
  assert.equal(meta.version, 1);
  assert.ok(meta.pullEnd < meta.lidPop && meta.lidPop < meta.end, 'tirage < saut du couvercle < fin');
  assert.ok(meta.end - meta.pullEnd < 2, 'l’ouverture tient dans le budget de 3 s');
  assert.ok(meta.uvScale > 0 && meta.height > 0);
});
