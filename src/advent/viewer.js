// Visionneuse plein écran des médias d'une case : photos en grand, vidéos dans le lecteur du cadeau
// (createPlayer). Balayage, flèches du clavier, Échap ; « Télécharger » et, quand le navigateur sait
// partager des fichiers (iOS, Android), « Enregistrer » via la feuille de partage.
//
// openViewer({ items, index, title }) -> Promise<void> (résolue à la fermeture)
//   items : [{ kind: 'image'|'video', url, posterUrl?, downloadUrl, filename, mime, width?, height? }]
import '../booster/booster.css'; // style du lecteur (.nc-booster .nc-player)
import { createPlayer } from '../booster/player.js';
import { playerTemplate } from '../booster/template.js';
import { h } from '../lib/dom.js';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const canShareFiles = () => {
  try {
    return !!navigator.canShare?.({ files: [new File(['x'], 'x.jpg', { type: 'image/jpeg' })] });
  } catch {
    return false;
  }
};
let seq = 0;

export function openViewer({ items, index = 0, title = '' }) {
  const opener = document.activeElement;
  const id = `adv-viewer-${++seq}`;
  const counter = h('p', { class: 'adv-viewer__count', 'aria-live': 'polite' });
  const slide = h('div', { class: 'adv-viewer__slide' });
  const prev = h('button', { type: 'button', class: 'adv-viewer__nav adv-viewer__nav--prev', 'aria-label': 'Précédent' }, '‹');
  const next = h('button', { type: 'button', class: 'adv-viewer__nav adv-viewer__nav--next', 'aria-label': 'Suivant' }, '›');
  const download = h('a', { class: 'btn small', download: '' }, 'Télécharger');
  const save = h('button', { type: 'button', class: 'btn small', hidden: !canShareFiles() }, 'Enregistrer');
  const status = h('p', { class: 'adv-viewer__status', role: 'status' });
  const close = h('button', { type: 'button', class: 'btn small adv-viewer__close' }, 'Fermer');
  const dialog = h('dialog', { class: 'adv-viewer', 'aria-labelledby': `${id}-title` },
    h('div', { class: 'adv-viewer__bar' },
      h('h2', { class: 'adv-viewer__title', id: `${id}-title` }, title || 'Photos et vidéos'), counter, close),
    h('div', { class: 'adv-viewer__stage' }, slide, prev, next),
    h('div', { class: 'adv-viewer__actions' }, download, save, status));
  // Le lecteur vidéo garde son style à l'intérieur d'un élément .nc-booster.
  const host = h('div', { class: 'nc-booster adv-viewer__player' });
  host.innerHTML = playerTemplate(`${id}-p`, 'Vidéo');
  document.body.append(dialog, host);

  let current = -1;
  let player = null;
  let blob = null; // fichier prêt à partager (média courant)
  let fetching = null;
  const say = (t) => { status.textContent = t; };

  function show(i) {
    const n = items.length;
    current = (i + n) % n;
    const it = items[current];
    player?.destroy();
    player = null;
    blob = null;
    fetching?.abort();
    fetching = null;
    say('');
    counter.textContent = n > 1 ? `${current + 1} / ${n}` : '';
    prev.hidden = next.hidden = n < 2;
    download.href = it.downloadUrl;
    download.setAttribute('download', it.filename);
    if (it.kind === 'image') {
      slide.replaceChildren(h('img', {
        class: 'adv-viewer__img', src: it.url, alt: `Photo ${current + 1}`, decoding: 'async', draggable: 'false',
        width: it.width ?? null, height: it.height ?? null,
      }));
    } else {
      const play = h('button', { type: 'button', class: 'adv-viewer__play', 'aria-haspopup': 'dialog' },
        it.posterUrl ? h('img', { src: it.posterUrl, alt: '', decoding: 'async', draggable: 'false' }) : h('span', { class: 'adv-viewer__noposter' }),
        h('span', { class: 'adv-viewer__badge', 'aria-hidden': 'true' }, '▶'),
        h('span', { class: 'adv-viewer__play-label' }, 'Regarder la vidéo'));
      slide.replaceChildren(play);
      player = createPlayer({
        dialog: host.querySelector('.nc-player'), trigger: play, reduced,
        video: { url: it.url, posterUrl: it.posterUrl, downloadUrl: it.downloadUrl, filename: it.filename },
      });
    }
  }

  // Partage d'un fichier : navigator.share doit suivre de près un geste ; si le téléchargement
  // a été long, un second appui ouvre la feuille de partage.
  async function onSave() {
    const it = items[current];
    if (!blob) {
      if (fetching) return;
      fetching = new AbortController();
      say('Préparation du fichier…');
      try {
        const res = await fetch(it.url, { signal: fetching.signal });
        if (!res.ok) throw new Error(String(res.status));
        blob = await res.blob();
      } catch (err) {
        if (err?.name !== 'AbortError') say('Téléchargement impossible : réessaie.');
        return;
      } finally {
        fetching = null;
      }
    }
    const file = new File([blob], it.filename, { type: blob.type || it.mime });
    if (!navigator.canShare?.({ files: [file] })) { download.click(); return; }
    try {
      await navigator.share({ files: [file], title: it.filename });
      say('');
    } catch (err) {
      if (err?.name === 'AbortError') return say('');
      if (err?.name === 'NotAllowedError') return say('Fichier prêt : touche « Enregistrer » à nouveau.');
      download.click();
    }
  }

  // Balayage horizontal (doigt ou souris), aussi sur l'affiche d'une vidéo ; un geste surtout
  // vertical ne change pas de média, et le clic qui suit un balayage n'ouvre pas le lecteur.
  let start = null;
  let swipedAt = 0;
  const onDown = (e) => {
    start = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e) => {
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    start = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3 && items.length > 1) {
      swipedAt = Date.now();
      show(current + (dx < 0 ? 1 : -1));
    }
  };
  const onClickCapture = (e) => {
    if (Date.now() - swipedAt < 400) { e.preventDefault(); e.stopPropagation(); }
  };
  const onKey = (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); show(current + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); show(current - 1); }
  };

  return new Promise((resolve) => {
    prev.addEventListener('click', () => show(current - 1));
    next.addEventListener('click', () => show(current + 1));
    close.addEventListener('click', () => dialog.close());
    save.addEventListener('click', onSave);
    dialog.addEventListener('keydown', onKey);
    slide.addEventListener('pointerdown', onDown);
    slide.addEventListener('pointerup', onUp);
    slide.addEventListener('pointercancel', () => { start = null; });
    slide.addEventListener('click', onClickCapture, true);
    // Clic sur le fond (hors du contenu) : ferme.
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => {
      player?.destroy();
      fetching?.abort();
      dialog.remove();
      host.remove();
      opener?.focus?.({ preventScroll: true });
      resolve();
    }, { once: true });
    show(index);
    dialog.showModal();
    close.focus();
  });
}
