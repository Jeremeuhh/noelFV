// Prépare le tirage dans le navigateur de l'admin : participants approuvés, foyers et exclusions
// -> paires pour la RPC admin_save_draw. Les paires ne sont jamais affichées, seulement envoyées.
import { draw } from '../draw.js';

// Même règle que la base (can_give) : foyer comparé sans casse ni espaces autour.
export const householdKey = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '');

/**
 * @param {Array<{user_id: string, name: string, household?: string|null}>} people participants approuvés
 * @param {Array<{giver_id: string, receiver_id: string}>} exclusions exclusions orientées de l'événement
 * @returns {{names: string[], excl: Array<[number, number]>}} entrées de draw()
 */
export function constraints(people, exclusions = []) {
  const index = new Map(people.map((p, i) => [p.user_id, i]));
  const keys = people.map((p) => householdKey(p.household));
  const excl = [];
  keys.forEach((k, i) => keys.forEach((l, j) => { if (i !== j && k && k === l) excl.push([i, j]); }));
  for (const x of exclusions) {
    const i = index.get(x.giver_id), j = index.get(x.receiver_id);
    if (i != null && j != null) excl.push([i, j]); // exclusion d'un participant non approuvé : sans objet
  }
  return { names: people.map((p) => p.name), excl };
}

// Tire au sort et renvoie les paires {giver_id, receiver_id} ; DrawError si c'est impossible.
export function planDraw(people, exclusions = [], drawFn = draw) {
  const { names, excl } = constraints(people, exclusions);
  const { to, mutual } = drawFn(names, excl);
  return { pairs: to.map((j, i) => ({ giver_id: people[i].user_id, receiver_id: people[j].user_id })), mutual };
}
