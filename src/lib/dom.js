// Outils DOM et formats partagés par les pages (repris de l'ancienne appli).

// Construit un élément ; le texte passe toujours par des nœuds texte (jamais de HTML venu de la base).
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v ?? '';
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  return el;
}

// Les saisies sont des entrées non fiables : on borne tout ce qu'on en lit.
export const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
// Texte sur plusieurs lignes (petit mot d'une case) : fins de ligne unifiées, borne en caractères
// et non en unités UTF-16, pour ne jamais couper un emoji en deux.
export const cleanText = (v, max) => (typeof v === 'string' ? [...v.replace(/\r\n?/g, '\n').trim()].slice(0, max).join('').trim() : '');

export function status(text = '', tone = '') {
  return h('p', { class: `status ${tone}`, role: 'status', 'aria-live': 'polite' }, text);
}

export function say(out, text, tone = '') {
  out.textContent = text;
  out.className = `status ${tone}`;
}

export async function copy(text, out, done = 'Lien copié.') {
  try { await navigator.clipboard.writeText(text); say(out, done, 'ok'); }
  catch { say(out, 'Copie impossible : sélectionne le lien et copie-le à la main.', 'warn'); }
}

// Bouton occupé pendant une opération asynchrone (annoncé aux lecteurs d'écran).
export async function busy(btn, label, fn) {
  const old = btn?.textContent;
  if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = label; }
  try { return await fn(); } finally {
    if (btn?.isConnected) { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = old; }
  }
}

// Champ libellé : field('email', 'Email', { type: 'email', ... }, 'aide facultative')
export function field(id, label, attrs = {}, hint = '') {
  const tag = attrs.tag || 'input';
  const { tag: _, ...rest } = attrs;
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    hint ? h('p', { class: 'hint', id: `${id}-aide` }, hint) : null,
    h(tag, { id, name: id, ...(hint ? { 'aria-describedby': `${id}-aide` } : {}), ...rest }));
}

// '2026-12-24' (date) ou horodatage ISO (timestamptz).
export function fmtDate(d) {
  if (!d) return '';
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(d);
  const opts = dateOnly ? { dateStyle: 'full' } : { dateStyle: 'full', timeStyle: 'short' };
  return new Date(dateOnly ? `${d}T00:00` : d).toLocaleString('fr-FR', opts);
}

// timestamptz <-> valeur d'un <input type="datetime-local"> (heure locale, à la minute).
export function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
export const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);

export function fmtMoney(n) {
  if (n == null || n === '') return '';
  const v = Number(n);
  return Number.isFinite(v)
    ? v.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: Number.isInteger(v) ? 0 : 2 })
    : '';
}

// Bloc « détails de l'événement » à partir d'une ligne events.
export function eventInfo(ev) {
  const rows = [['Budget', fmtMoney(ev.budget)], ['Quand', fmtDate(ev.event_date)], ['Où', ev.place]].filter(([, v]) => v);
  return h('div', { class: 'event' },
    rows.length ? h('dl', {}, rows.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])) : null,
    ev.message ? h('p', { class: 'msg' }, ev.message) : null);
}

// Vrai si le tirage est fait et que la date d'ouverture éventuelle est passée.
export const revealed = (ev, now = new Date()) =>
  ev.status === 'drawn' && (!ev.reveal_at || new Date(ev.reveal_at) <= now);
