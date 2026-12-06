// Calendrier de l'Avent d'un participant : une grille de paquets, un par case. Une case fermée ne
// montre que sa date (la base ne livre rien d'autre) ; disponible, elle s'ouvre avec playOpening
// puis révèle le petit mot de l'organisateur et ses photos et vidéos ; ouverte, elle se revoit à volonté.
//
// mountCalendar(container, { eventId, eventTitle, focusItem }) -> Promise<{ reload(), destroy() }>
//   focusItem : id d'une case à mettre en avant (lien du mail « Une nouvelle surprise t'attend »)
import './advent.css';
import { sb } from '../lib/supabase.js';
import { h } from '../lib/dom.js';
import { message } from '../lib/errors.js';
import { dayLabel, hourLabel, whenLabel } from '../lib/paris.js';
import { mediaFilename } from '../lib/media.js';
import { giftFor, giftSvg } from '../decor/gifts.js';
import { playOpening } from './opening.js';
import { openViewer } from './viewer.js';

const SIGNED_FOR = 6 * 3600; // secondes : de quoi revoir les médias sans recharger
const MAX_DELAY = 2 ** 31 - 1; // plafond de setTimeout

// URLs signées par lot : affichage, et téléchargement (paramètre download, hors signature).
async function signMedia(media, base) {
  const paths = media.flatMap((m) => [m.path, m.poster_path].filter(Boolean));
  const { data, error } = await sb.storage.from('videos').createSignedUrls(paths, SIGNED_FOR);
  if (error) throw error;
  const url = Object.fromEntries((data ?? []).filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
  return media.map((m, i) => {
    const filename = mediaFilename(base, i + 1, m.mime);
    const play = url[m.path];
    return {
      kind: m.kind, mime: m.mime, width: m.width, height: m.height, filename,
      url: play, posterUrl: m.poster_path ? url[m.poster_path] : undefined,
      downloadUrl: play && `${play}&download=${encodeURIComponent(filename)}`,
    };
  }).filter((m) => m.url);
}

// Le petit mot de la case : une carte crème, en texte brut (le CSS garde les retours à la ligne).
const letter = (text) => h('figure', { class: 'adv-letter' },
  h('figcaption', { class: 'adv-letter__label' }, 'Un petit mot glissé dans la case'),
  h('p', { class: 'adv-letter__text' }, text));

export async function mountCalendar(container, { eventId, eventTitle = '', focusItem = null }) {
  const grid = h('ol', { class: 'adv-grid' });
  const note = h('p', { class: 'adv-note', role: 'status' });
  container.append(grid, note);
  let items = [];
  let timer = 0;
  let spotlight = focusItem; // mise en avant au premier affichage seulement

  async function load() {
    const { data, error } = await sb.rpc('advent_calendar', { p_event_id: eventId });
    if (error) {
      note.textContent = message(error);
      return;
    }
    items = (data ?? []).sort((a, b) => a.unlock_at.localeCompare(b.unlock_at));
    draw();
    schedule();
  }

  // Rechargement automatique au prochain déblocage (et au retour sur l'onglet).
  function schedule() {
    clearTimeout(timer);
    const next = items.filter((it) => !it.unlocked).map((it) => Date.parse(it.unlock_at)).sort((a, b) => a - b)[0];
    if (next) timer = setTimeout(load, Math.min(MAX_DELAY, Math.max(0, next - Date.now()) + 1500));
  }
  const onVisible = () => { if (document.visibilityState === 'visible') load(); };
  document.addEventListener('visibilitychange', onVisible);

  function state(it) {
    if (!it.unlocked) return 'locked';
    if (!it.media?.length && !it.message) return 'empty';
    return it.opened_at ? 'opened' : 'ready';
  }

  function draw() {
    const focused = document.activeElement?.dataset?.item;
    if (!items.length) {
      grid.replaceChildren();
      note.textContent = 'Les cases arrivent bientôt : l’organisateur prépare le calendrier.';
      return;
    }
    note.textContent = '';
    grid.replaceChildren(...items.map((it, i) => {
      const st = state(it);
      const day = dayLabel(it.unlock_at);
      const n = it.media?.length ?? 0; // case fermée : media est null
      const hint = {
        locked: `S’ouvre à ${hourLabel(it.unlock_at)}`, // la date est juste au-dessus
        empty: 'Bientôt rempli',
        ready: 'À ouvrir',
        opened: n > 1 ? `${n} souvenirs` : n ? '1 souvenir' : 'Un petit mot',
      }[st];
      const btn = h('button', {
        type: 'button', class: `adv-cell adv-cell--${st}`, 'data-item': it.id,
        'aria-label': `${day} : ${hint}`, // fermée ou vide, elle répond quand même (date, patience)
      });
      const art = h('span', { class: 'adv-cell__art' });
      art.innerHTML = giftSvg(giftFor(i), { size: null });
      btn.append(art, h('span', { class: 'adv-cell__day' }, day), h('span', { class: 'adv-cell__hint' }, hint));
      if (st === 'locked') btn.append(h('span', { class: 'adv-cell__lock', 'aria-hidden': 'true' }));
      btn.addEventListener('click', () => open(it, i, btn));
      return h('li', {}, btn);
    }));
    if (focused) grid.querySelector(`[data-item="${focused}"]`)?.focus({ preventScroll: true });
    if (spotlight) highlight(spotlight);
  }

  // La case du lien : halo, défilement jusqu'à elle, focus, et ce qu'on peut en faire.
  function highlight(id) {
    const it = items.find((x) => x.id === id);
    const btn = it && grid.querySelector(`[data-item="${id}"]`);
    spotlight = null;
    if (!btn) return;
    btn.classList.add('adv-cell--spot');
    const smooth = matchMedia('(prefers-reduced-motion: no-preference)').matches;
    btn.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
    btn.focus({ preventScroll: true });
    const st = state(it);
    const day = dayLabel(it.unlock_at);
    if (st === 'ready') note.textContent = `Ta surprise du ${day} t’attend : touche le paquet pour l’ouvrir.`;
    else if (st === 'opened') note.textContent = `Tu as déjà ouvert la case du ${day} : touche-la pour la revoir.`;
    else open(it, items.indexOf(it), btn); // fermée ou vide : la même réponse qu'au toucher
  }

  function open(it, i, btn) {
    const st = state(it);
    if (st === 'locked') {
      note.textContent = `Patience : cette case s’ouvre le ${whenLabel(it.unlock_at)}.`;
      return;
    }
    if (st === 'empty') {
      note.textContent = 'Cette case attend encore ses photos et vidéos : reviens un peu plus tard.';
      return;
    }
    note.textContent = '';
    reveal(it, i, btn, st === 'ready');
  }

  // Surimpression plein écran : animation d'ouverture (la première fois), puis la galerie.
  async function reveal(it, i, btn, first) {
    const day = dayLabel(it.unlock_at);
    const heading = it.title || `Case du ${day}`;
    const stage = h('div', { class: 'adv-stage__inner' });
    const closeBtn = h('button', { type: 'button', class: 'btn small adv-stage__close' }, 'Fermer');
    const dialog = h('dialog', { class: 'adv-stage', 'aria-label': heading }, closeBtn, stage);
    document.body.append(dialog);
    // Fermer reste possible pendant l'ouverture : la 3D attend un geste, et playOpening s'arrête
    // proprement quand la surimpression se ferme.
    closeBtn.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { dialog.remove(); btn.focus({ preventScroll: true }); }, { once: true });
    dialog.showModal();

    const signing = it.media?.length ? signMedia(it.media, `${eventTitle} ${day}`).catch((err) => err) : Promise.resolve([]);
    if (first) {
      // L'ouverture est enregistrée dès le début (then : la requête part tout de suite, les requêtes
      // supabase-js ne partant qu'au premier then) : un rechargement pendant l'animation ne la perd pas.
      const marking = sb.rpc('mark_advent_opened', { p_item_id: it.id }).then((r) => r);
      await playOpening(stage, { variant: giftFor(i), label: day });
      const { data: at, error } = await marking;
      if (!error) it.opened_at = at;
      draw();
    }
    const media = await signing;
    if (!dialog.open) return;
    const words = it.message ? letter(it.message) : null;
    if (media instanceof Error || (it.media?.length && !media.length)) {
      stage.replaceChildren(...[h('h2', { class: 'adv-stage__title' }, heading), words,
        h('p', { class: 'warn' }, media instanceof Error ? message(media) : 'Ces médias sont introuvables pour le moment.')].filter(Boolean));
      return;
    }
    const thumbs = media.map((m, k) => {
      const b = h('button', { type: 'button', class: `adv-thumb adv-thumb--${m.kind}`, 'aria-label': `${m.kind === 'video' ? 'Vidéo' : 'Photo'} ${k + 1} sur ${media.length}` });
      const src = m.kind === 'image' ? m.url : m.posterUrl;
      b.append(src ? h('img', { src, alt: '', loading: 'lazy', decoding: 'async' }) : h('span', { class: 'adv-thumb__blank' }));
      if (m.kind === 'video') b.append(h('span', { class: 'adv-thumb__badge', 'aria-hidden': 'true' }, '▶'));
      b.addEventListener('click', () => openViewer({ items: media, index: k, title: heading }));
      return h('li', {}, b);
    });
    // replaceChildren (DOM natif) écrirait « null » : seuls les nœuds présents passent.
    stage.replaceChildren(...[
      h('p', { class: 'adv-stage__day' }, day),
      h('h2', { class: 'adv-stage__title', tabindex: '-1' }, heading),
      words,
      ...(media.length ? [
        h('ul', { class: `adv-gallery${media.length === 1 ? ' adv-gallery--one' : ''}` }, thumbs),
        h('p', { class: 'muted adv-stage__hint' }, 'Touche une photo ou une vidéo pour l’ouvrir en grand, la télécharger ou l’enregistrer.'),
      ] : []),
    ].filter(Boolean));
    stage.querySelector('.adv-stage__title').focus({ preventScroll: true });
  }

  await load();
  return {
    reload: load,
    destroy() {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    },
  };
}
