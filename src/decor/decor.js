// Décor de Noël commun à toutes les pages : ciel étoilé, guirlande et traîneau dans l'en-tête,
// neige, boules suspendues, étincelles au clic. Purement décoratif (aria-hidden), coupé avec
// prefers-reduced-motion ou le bouton du pied de page, et en pause quand l'onglet est caché.
import './decor.css';
import { art, injectSprite } from './art.js';
import { startSnow } from './snow.js';

// Riche : accueil, inscription, cadeau. Sobre : l'organisation, qui doit rester très lisible.
const LEVELS = { 'index.html': 'riche', 'inscription.html': 'riche', 'cadeau.html': 'riche', 'admin.html': 'sobre' };
const KEY = 'noelfv:animations';
const root = document.documentElement;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const wide = matchMedia('(min-width: 640px)');

const page = () => location.pathname.split('/').pop() || 'index.html';
const calm = () => { try { return localStorage.getItem(KEY) === 'off'; } catch { return false; } };
const moving = () => !reduce.matches && !calm();

let stopSnow = null;
function snow(level) {
  const on = moving() && level !== 'sobre';
  if (on && !stopSnow) stopSnow = startSnow((level === 'riche' ? 1 : 0.5) * (wide.matches ? 1 : 0.7));
  if (!on && stopSnow) { stopSnow(); stopSnow = null; }
}

function bulbs(garland) {
  const n = Math.ceil(innerWidth / 48) + 1;
  while (garland.children.length < n) garland.append(document.createElement('i'));
}

function header() {
  const top = document.querySelector('.top');
  if (!top || top.querySelector('.sky')) return;
  const sky = document.createElement('div');
  sky.className = 'sky';
  sky.setAttribute('aria-hidden', 'true');
  const garland = document.createElement('div');
  garland.className = 'garland';
  bulbs(garland);
  addEventListener('resize', () => bulbs(garland));
  sky.innerHTML = `<div class="sleigh">${art('team')}</div>`;
  sky.prepend(garland);
  // Boules suspendues sous l'en-tête, dans les marges des grands écrans (hors de .sky, qui rogne).
  const hangers = document.createElement('div');
  hangers.className = 'hangers';
  hangers.setAttribute('aria-hidden', 'true');
  hangers.innerHTML = ['red', 'gold', 'green', 'red']
    .map((c, i) => `<span class="hanger hanger--${i + 1}">${art('bauble', `b-${c}`)}</span>`).join('');
  top.prepend(sky, hangers);
}

// Bouton du pied de page pour couper la neige et les animations (WCAG 2.2.2), mémorisé.
function toggle(level) {
  const foot = document.querySelector('.foot');
  if (!foot || reduce.matches) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn small calm-toggle';
  const label = () => { btn.textContent = calm() ? 'Remettre la neige et les animations' : 'Arrêter la neige et les animations'; };
  btn.addEventListener('click', () => {
    try { localStorage.setItem(KEY, calm() ? 'on' : 'off'); } catch { /* stockage indisponible */ }
    root.classList.toggle('calme', calm());
    label();
    snow(level);
  });
  label();
  foot.append(btn);
}

// Petite gerbe d'étincelles dorées au clic sur un bouton (transform et opacity seulement).
function sparkle(e) {
  const btn = e.target.closest?.('.btn');
  if (!btn || btn.disabled || !moving() || e.detail === 0) return; // detail 0 : clavier
  const burst = document.createElement('span');
  burst.className = 'sparkle';
  burst.setAttribute('aria-hidden', 'true');
  burst.style.setProperty('left', `${e.clientX}px`);
  burst.style.setProperty('top', `${e.clientY}px`);
  for (let i = 0; i < 8; i++) {
    const s = document.createElement('i');
    const a = (i / 8) * Math.PI * 2 + Math.random() * 0.4;
    const d = 18 + Math.random() * 14;
    s.style.setProperty('--dx', `${Math.cos(a) * d}px`);
    s.style.setProperty('--dy', `${Math.sin(a) * d}px`);
    burst.append(s);
  }
  document.body.append(burst);
  setTimeout(() => burst.remove(), 700);
}

export function decorate() {
  const level = LEVELS[page()] ?? 'doux';
  root.dataset.decor = level;
  root.classList.toggle('calme', calm());
  injectSprite();
  header();
  toggle(level);
  snow(level);
  reduce.addEventListener('change', () => snow(level));
  document.addEventListener('visibilitychange', () => root.classList.toggle('paused', document.hidden));
  document.addEventListener('click', sparkle);
}
