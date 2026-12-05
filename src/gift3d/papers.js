// Papiers et rubans des 8 variantes, peints au runtime (Canvas 2D) : aucun fichier de texture.
// Teintes et motifs repris de src/decor/gifts.js (même palette C, mêmes tuiles <pattern>) pour
// que la grille 2D et le paquet 3D concordent ; tests/gift3d.test.js vérifie la palette.
//
// Une tuile vaut `period` (en largeurs de boîte, comme le motif SVG rapporté à sa boîte).
// Le modèle stocke ses UV à 0,25 par unité : répéter une tuile de période p = 4 / p fois.

export const C = { red: '#c0392b', red2: '#a3262a', green: '#2c6a50', green2: '#1f4d3a', gold: '#e9c46a', gold2: '#c99a2e', cream: '#fffdf8', line: '#e4dccd', kraft: '#c99c6b', kraft2: '#b0844f', brown: '#6b4226' };

const STAR = 'M8 2l1.5 3.6 3.9.3-3 2.5.9 3.8L8 10.2l-3.3 2 .9-3.8-3-2.5 3.9-.3z';

function dot(ctx, x, y, r, color, alpha = 1) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

// Générateur déterministe : le kraft a le même grain à chaque ouverture.
function rng(seed) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/**
 * shape : 'box' ou 'round' ; height : hauteur relative de la boîte ; ribbon : 'metal', 'satin'
 * ou 'twine' ; tile : [largeur, hauteur] de la tuile SVG ; box : largeur de la boîte SVG ;
 * sprig : brin de sapin et baies ; matte : papier mat ; paint(ctx) dessine une tuile en unités SVG.
 */
export const PAPERS = {
  classique: {
    shape: 'box', height: 1, ribbon: { kind: 'metal', color: C.gold }, tile: [10, 10], box: 68,
    paint(ctx) {
      ctx.fillStyle = C.red;
      ctx.fillRect(0, 0, 10, 10);
      dot(ctx, 5, 5, 1.3, C.gold, 0.55);
    },
  },
  rayures: {
    // Rayures en biais : 45° (au lieu de 40°) pour une tuile qui se raccorde.
    shape: 'box', height: 1.4, ribbon: { kind: 'satin', color: C.red }, tile: [10 * Math.SQRT2, 10 * Math.SQRT2], box: 48,
    paint(ctx) {
      const t = 10 * Math.SQRT2;
      ctx.fillStyle = C.green;
      ctx.fillRect(0, 0, t, t);
      ctx.strokeStyle = C.cream;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 4;
      for (let k = -1; k <= 2; k++) {
        ctx.beginPath();
        ctx.moveTo(k * t + t, -t);
        ctx.lineTo(k * t - 2 * t, 2 * t);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    },
  },
  etoiles: {
    shape: 'box', height: 0.62, ribbon: { kind: 'satin', color: C.green }, tile: [16, 14], box: 80,
    paint(ctx) {
      ctx.fillStyle = C.cream;
      ctx.fillRect(0, 0, 16, 14);
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = C.gold2;
      ctx.fill(new Path2D(STAR));
      ctx.globalAlpha = 1;
    },
  },
  pois: {
    shape: 'round', height: 0.95, ribbon: { kind: 'satin', color: C.green }, tile: [12, 12], box: 64,
    paint(ctx) {
      ctx.fillStyle = C.red;
      ctx.fillRect(0, 0, 12, 12);
      dot(ctx, 3, 3, 2.2, C.cream);
      dot(ctx, 9, 9, 2.2, C.cream);
    },
  },
  ecossais: {
    shape: 'box', height: 1, ribbon: { kind: 'satin', color: C.cream }, tile: [18, 18], box: 68,
    paint(ctx) {
      ctx.fillStyle = C.red2;
      ctx.fillRect(0, 0, 18, 18);
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = C.green2;
      ctx.fillRect(0, 0, 18, 7);
      ctx.fillRect(0, 0, 7, 18);
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = C.gold;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(12, 18);
      ctx.moveTo(0, 12);
      ctx.lineTo(18, 12);
      ctx.stroke();
      ctx.globalAlpha = 1;
    },
  },
  kraft: {
    shape: 'box', height: 1, ribbon: { kind: 'twine', color: C.brown }, tile: [40, 40], box: 64, sprig: true, matte: true,
    paint(ctx) {
      ctx.fillStyle = C.kraft;
      ctx.fillRect(0, 0, 40, 40);
      const r = rng(7);
      ctx.lineCap = 'round';
      // Fibres : chaque trait est aussi tracé décalé d'une tuile, pour un raccord invisible.
      for (let i = 0; i < 70; i++) {
        const x = r() * 40;
        const y = r() * 40;
        const a = (r() - 0.5) * 0.9;
        const len = 2 + r() * 5;
        ctx.strokeStyle = r() < 0.5 ? C.kraft2 : C.brown;
        ctx.globalAlpha = 0.12 + r() * 0.18;
        ctx.lineWidth = 0.25 + r() * 0.35;
        for (const dx of [-40, 0, 40]) {
          for (const dy of [-40, 0, 40]) {
            ctx.beginPath();
            ctx.moveTo(x + dx, y + dy);
            ctx.lineTo(x + dx + Math.cos(a) * len, y + dy + Math.sin(a) * len);
            ctx.stroke();
          }
        }
      }
      ctx.globalAlpha = 1;
    },
  },
  papillote: {
    shape: 'round', height: 0.9, ribbon: { kind: 'metal', color: C.gold }, tile: [12, 10], box: 48,
    paint(ctx) {
      ctx.fillStyle = C.cream;
      ctx.fillRect(0, 0, 12, 10);
      ctx.fillStyle = C.red;
      ctx.fillRect(0, 0, 6, 10);
    },
  },
  flocons: {
    shape: 'box', height: 1.1, ribbon: { kind: 'satin', color: C.red }, tile: [20, 20], box: 60,
    paint(ctx) {
      ctx.fillStyle = C.green2;
      ctx.fillRect(0, 0, 20, 20);
      ctx.save();
      ctx.translate(10, 10);
      ctx.strokeStyle = C.cream;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 1.2;
      ctx.lineCap = 'round';
      ctx.stroke(new Path2D('M0-5V5M-4.3-2.5 4.3 2.5M-4.3 2.5 4.3-2.5'));
      ctx.restore();
      dot(ctx, 1, 2, 1, C.cream, 0.6);
    },
  },
};

export const paperFor = (variant) => PAPERS[variant] ?? PAPERS.classique;

/** Période du motif en largeurs de boîte : [horizontale, verticale]. */
export const periodOf = (paper) => [paper.tile[0] / paper.box, paper.tile[1] / paper.box];

/** Une tuile du papier, `px` pixels de large, prête à devenir une texture répétée. */
export function paintTile(paper, px = 256) {
  const [tw, th] = paper.tile;
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = Math.round((px * th) / tw);
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / tw, canvas.height / th);
  paper.paint(ctx);
  return canvas;
}

/** Ficelle : brins torsadés le long du ruban (u = longueur). */
export function paintTwine(px = 64) {
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = C.brown;
  ctx.fillRect(0, 0, px, px);
  ctx.strokeStyle = C.kraft2;
  ctx.lineWidth = px / 10;
  for (let k = -1; k <= 2; k++) {
    ctx.beginPath();
    ctx.moveTo((k * px) / 2, 0);
    ctx.lineTo((k * px) / 2 + px / 2, px);
    ctx.stroke();
  }
  return canvas;
}

/**
 * Étiquette : papier crème, œillet doré et libellé (ex. « 12 déc. »). UV de TagMesh : 0-1 sur la
 * plaque ; dims (extras du modèle) : largeur w, hauteur h, œillet à `hole` sous le haut.
 */
export function paintTag(label, font, dims = { w: 0.32, h: 0.23, hole: 0.03 }, px = 512) {
  const w = px;
  const h = Math.round((px * dims.h) / dims.w);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = C.cream;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = C.line;
  ctx.lineWidth = w * 0.012;
  ctx.strokeRect(w * 0.06, h * 0.28, w * 0.88, h * 0.64);
  // L'œillet est le pivot de l'étiquette.
  const hy = h * (dims.hole / dims.h);
  dot(ctx, w / 2, hy, w * 0.038, C.gold2);
  dot(ctx, w / 2, hy, w * 0.02, C.brown);
  const text = String(label || '').trim();
  if (text) {
    let size = h * 0.34;
    ctx.font = `${size}px ${font}`;
    const max = w * 0.78;
    const width = ctx.measureText(text).width;
    if (width > max) {
      size *= max / width;
      ctx.font = `${size}px ${font}`;
    }
    ctx.fillStyle = C.red2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h * 0.61);
  } else {
    ctx.fillStyle = C.gold2;
    ctx.translate(w / 2 - 40, h * 0.61 - 37);
    ctx.scale(5, 5);
    ctx.fill(new Path2D(STAR));
  }
  return canvas;
}

/** Dégradé radial (étincelles, fond lumineux, ombre au sol). */
export function paintRadial(stops, px = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(px / 2, px / 2, 0, px / 2, px / 2, px / 2);
  for (const [at, color] of stops) g.addColorStop(at, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, px, px);
  return canvas;
}

/** Lumière qui monte : intense en bas (v = 1 dans l'UV glTF), nulle en haut, adoucie sur les bords en u si `beam`. */
export function paintBeam(beam = false, px = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = beam ? px : 4;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, px);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.55, 'rgba(255,255,255,.35)');
  g.addColorStop(1, 'rgba(255,255,255,1)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, px);
  if (beam) {
    ctx.globalCompositeOperation = 'destination-in';
    const s = ctx.createLinearGradient(0, 0, px, 0);
    s.addColorStop(0, 'rgba(0,0,0,0)');
    s.addColorStop(0.5, 'rgba(0,0,0,1)');
    s.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = s;
    ctx.fillRect(0, 0, px, px);
  }
  return canvas;
}
