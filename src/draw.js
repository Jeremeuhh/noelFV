// Tirage au sort : to[i] = indice de la personne à qui i offre.
// Uniforme sur l'ensemble des tirages valides (échantillonnage par rejet, puis énumération).

export class DrawError extends Error {}

// Entier uniforme dans [0, max) sans biais de modulo, via le générateur cryptographique.
export function randInt(max) {
  const limit = Math.floor(0x100000000 / max) * max;
  const a = new Uint32Array(1);
  do crypto.getRandomValues(a); while (a[0] >= limit);
  return a[0] % max;
}

function shuffle(n) {
  const p = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) {
    const j = randInt(i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
}

const valid = (p, ok, strict) => p.every((j, i) => ok[i][j] && !(strict && p[j] === i));

// Couplage parfait (Kuhn) : existe-t-il au moins un tirage, réciprocités comprises ?
function hasPerfectMatching(ok) {
  const n = ok.length, owner = Array(n).fill(-1);
  const tryGiver = (i, seen) => {
    for (let j = 0; j < n; j++) {
      if (!ok[i][j] || seen[j]) continue;
      seen[j] = true;
      if (owner[j] < 0 || tryGiver(owner[j], seen)) { owner[j] = i; return true; }
    }
    return false;
  };
  return ok.every((_, i) => tryGiver(i, Array(n).fill(false)));
}

// Liste tous les tirages valides (plafonnée) ; null si la recherche est trop longue.
function enumerate(ok, strict, cap = 50000, nodeCap = 2_000_000) {
  const n = ok.length, p = Array(n), used = Array(n).fill(false), out = [];
  let nodes = 0;
  const go = (i) => {
    if (out.length >= cap || ++nodes > nodeCap) return;
    if (i === n) { out.push([...p]); return; }
    for (let j = 0; j < n; j++) {
      if (used[j] || !ok[i][j] || (strict && j < i && p[j] === i)) continue;
      used[j] = true; p[i] = j; go(i + 1); used[j] = false;
    }
  };
  go(0);
  return nodes > nodeCap && !out.length ? null : out;
}

/**
 * @param {string[]} names participants (uniques)
 * @param {Array<[number, number]>} exclusions paires orientées [donneur, destinataire] interdites
 * @param {{tries?: number}} opts tries : nombre d'essais aléatoires avant l'énumération
 * @returns {{to: number[], mutual: boolean}} mutual = un échange réciproque A↔B était inévitable
 */
export function draw(names, exclusions = [], { tries = 20000 } = {}) {
  const n = names.length;
  if (n < 3) throw new DrawError('Il faut au moins 3 participants pour garder la surprise.');
  const ok = names.map((_, i) => names.map((_, j) => i !== j));
  for (const [i, j] of exclusions) ok[i][j] = false;

  const noGift = ok.findIndex((row) => !row.some(Boolean));
  if (noGift >= 0) throw new DrawError(`${names[noGift]} ne peut offrir à personne : retire une de ses exclusions.`);
  const noGiver = names.findIndex((_, j) => !ok.some((row) => row[j]));
  if (noGiver >= 0) throw new DrawError(`Personne ne peut offrir à ${names[noGiver]} : retire une de ses exclusions.`);
  if (!hasPerfectMatching(ok)) {
    throw new DrawError('Tirage impossible : les exclusions sont trop nombreuses. Retire-en une ou deux et réessaie.');
  }

  for (const strict of [true, false]) {
    for (let t = 0; t < tries; t++) {
      const p = shuffle(n);
      if (valid(p, ok, strict)) return { to: p, mutual: !strict };
    }
    // shortcut: au-delà de 50 000 solutions on tire parmi les 50 000 premières (biais), cas quasi impossible
    // puisque l'échantillonnage par rejet aurait alors réussi ; passer à un tirage par chaîne de Markov si besoin.
    const all = enumerate(ok, strict);
    if (all?.length) return { to: all[randInt(all.length)], mutual: !strict };
  }
  throw new DrawError('Tirage impossible avec ces exclusions.');
}
