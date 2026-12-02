// Bande à déchirer : bords dentelés (clip-path) et geste de glissé (Pointer Events).

const TOP_TEETH = 26; // sertissage du haut du paquet
const CUT_TEETH = 17; // dents de la déchirure
const CRIMP = 5; // profondeur du sertissage, en px
export const TOOTH = 8; // profondeur maximale de la déchirure, en px (= --nc-tooth dans booster.css)

// Pseudo-aléatoire stable : la déchirure garde la même forme d'une ouverture à l'autre.
const noise = (i) => {
  const v = Math.sin(i * 12.9898) * 43758.5453;
  return v - Math.floor(v);
};

// Chaque bord : liste de [x de 0 à 1, profondeur en px].
const topEdge = Array.from({ length: TOP_TEETH + 1 }, (_, i) => [i / TOP_TEETH, i % 2 ? CRIMP : 0]);
const cutEdge = Array.from({ length: CUT_TEETH + 1 }, (_, i) => {
  const edge = i === 0 || i === CUT_TEETH;
  const x = edge ? i / CUT_TEETH : (i + (noise(i) - 0.5) * 0.55) / CUT_TEETH;
  return [x, i % 2 ? TOOTH * (0.55 + noise(i + 40) * 0.45) : 0];
});

function depthAt(edge, x) {
  for (let i = 1; i < edge.length; i++) {
    const [x1, y1] = edge[i];
    if (x <= x1) {
      const [x0, y0] = edge[i - 1];
      return x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return edge[edge.length - 1][1];
}

const pct = (x) => `${(x * 100).toFixed(2)}%`;
const px = (v) => `${v.toFixed(1)}px`;
const fromBottom = (v) => `calc(100% - ${px(v)})`;

/** Morceau de bande entre a et b (0 à 1) : haut serti, bas dentelé. */
export function stripClip(a, b) {
  if (b - a < 0.001) return 'polygon(0 0, 0 0, 0 0)';
  const inside = (edge) => edge.filter(([x]) => x > a && x < b);
  const pts = [`${pct(a)} ${px(depthAt(topEdge, a))}`];
  for (const [x, y] of inside(topEdge)) pts.push(`${pct(x)} ${px(y)}`);
  pts.push(`${pct(b)} ${px(depthAt(topEdge, b))}`, `${pct(b)} ${fromBottom(depthAt(cutEdge, b))}`);
  for (const [x, y] of inside(cutEdge).reverse()) pts.push(`${pct(x)} ${fromBottom(y)}`);
  pts.push(`${pct(a)} ${fromBottom(depthAt(cutEdge, a))}`);
  return `polygon(${pts.join(', ')})`;
}

/** Corps du paquet : haut dentelé emboîté sous la bande (il commence TOOTH px plus haut), bas serti. */
export function bodyClip() {
  const pts = cutEdge.map(([x, y]) => `${pct(x)} ${px(TOOTH - y)}`);
  for (const [x, y] of [...topEdge].reverse()) pts.push(`${pct(x)} ${fromBottom(y)}`);
  return `polygon(${pts.join(', ')})`;
}

export function setClip(el, value) {
  el.style.clipPath = value;
  el.style.webkitClipPath = value;
}

/**
 * Glissé horizontal sur la zone de déchirure, dans un sens ou dans l'autre.
 * onStart(e) peut renvoyer false pour refuser le geste.
 * onMove(p, dir, e) : progression de 0 à 1 (il faut parcourir 80 % de la largeur) ; dir = 1 ou -1.
 * onEnd(p, dir) au relâchement ou à l'annulation.
 */
export function createTearGesture(zone, { getWidth, onStart, onMove, onEnd }) {
  let drag = null;

  const down = (e) => {
    if (drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (onStart(e) === false) return;
    drag = { id: e.pointerId, x0: e.clientX, dir: 0, p: 0, w: Math.max(1, getWidth()) };
    try {
      zone.setPointerCapture(e.pointerId);
    } catch {
      /* pointeur déjà relâché */
    }
  };
  const move = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x0;
    if (!drag.dir) {
      if (Math.abs(dx) < 6) return;
      drag.dir = Math.sign(dx);
    }
    drag.p = Math.min(1, Math.max(0, (dx * drag.dir) / (drag.w * 0.8)));
    onMove(drag.p, drag.dir, e);
  };
  const up = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { p, dir } = drag;
    drag = null;
    onEnd(p, dir || 1);
  };

  zone.addEventListener('pointerdown', down);
  zone.addEventListener('pointermove', move);
  zone.addEventListener('pointerup', up);
  zone.addEventListener('pointercancel', up);
  return {
    cancel() {
      drag = null;
    },
    destroy() {
      drag = null;
      zone.removeEventListener('pointerdown', down);
      zone.removeEventListener('pointermove', move);
      zone.removeEventListener('pointerup', up);
      zone.removeEventListener('pointercancel', up);
    },
  };
}
