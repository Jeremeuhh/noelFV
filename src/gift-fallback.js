// Ouverture du cadeau, version simple : le paquet (CSS .present) s'ouvre, puis la carte du
// destinataire et la vidéo apparaissent. Même contrat que l'animation booster (src/booster/),
// qui pourra la remplacer sans toucher à la page :
//
// mountBooster(container, opts) -> { destroy() }
// opts = {
//   recipient: { name: string, wishes?: string },
//   event: { title: string, date?: string /* ISO */, place?: string, budget?: string, message?: string },
//   video: { url: string, posterUrl?: string, downloadUrl?: string, filename?: string } | null,
//     // video null, absente ou d'url vide : « Ta vidéo arrive bientôt. »
//   alreadyOpened?: boolean,
//   onOpened?: () => void   // appelé une fois, à la fin de la première ouverture (-> mark_opened)
// }
import { h, fmtDate } from './lib/dom.js';
import { GROUP } from './config.js';

export function mountBooster(container, opts) {
  const { recipient, event = {}, video, alreadyOpened = false, onOpened } = opts;
  const slow = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  let opened = alreadyOpened, timer = 0, gone = false;
  const root = h('div', { class: 'reveal' });

  const present = h('button', { type: 'button', class: 'present', onclick: () => {
    if (present.classList.contains('opening')) return;
    present.classList.add('opening');
    timer = setTimeout(() => {
      show(true);
      if (!opened) { opened = true; onOpened?.(); }
    }, slow ? 1100 : 0);
  } },
  h('span', { class: 'lid', 'aria-hidden': 'true' }),
  h('span', { class: 'box', 'aria-hidden': 'true' }),
  h('span', { class: 'present-label' }, 'Ouvre ton cadeau'));

  function close() {
    present.classList.remove('opening');
    root.replaceChildren(present);
    present.focus();
  }

  function show(focus) {
    root.replaceChildren(giftCard(recipient, event, close), videoCard(video, () => gone));
    if (focus) root.querySelector('.gift .name').focus();
  }

  if (alreadyOpened) show(false); else root.append(present);
  container.replaceChildren(root);
  return {
    destroy() { gone = true; clearTimeout(timer); container.replaceChildren(); },
  };
}

function giftCard(recipient, event, onHide) {
  const rows = [['Budget', event.budget], ['Quand', fmtDate(event.date)], ['Où', event.place]].filter(([, v]) => v);
  return h('section', { class: 'gift', 'aria-label': 'Ton cadeau' },
    h('p', { class: 'label' }, 'Tu offres un cadeau à'),
    h('h2', { class: 'name', tabindex: '-1' }, recipient?.name ?? ''),
    recipient?.wishes
      ? [h('p', { class: 'label' }, 'Sa liste d’envies'), h('p', { class: 'wish' }, recipient.wishes)]
      : h('p', { class: 'muted' }, 'Pas de liste d’envies : à toi de mener l’enquête !'),
    rows.length || event.message
      ? h('div', { class: 'event' },
          rows.length ? h('dl', {}, rows.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])) : null,
          event.message ? h('p', { class: 'msg' }, event.message) : null)
      : null,
    h('p', { class: 'secret' }, `Chut… Joyeux Noël, les ${GROUP} !`),
    h('button', { type: 'button', class: 'btn small', onclick: onHide }, 'Masquer'));
}

function videoCard(video, isGone) {
  if (!video?.url) {
    return h('section', { class: 'card clip-card', 'aria-label': 'Ta vidéo' }, h('h2', {}, 'Ta vidéo'), h('p', {}, 'Ta vidéo arrive bientôt.'));
  }
  const filename = video.filename || 'video-noel.mp4';
  const out = h('p', { class: 'status', role: 'status', 'aria-live': 'polite' });
  return h('section', { class: 'card clip-card', 'aria-label': 'Ta vidéo' },
    h('h2', {}, 'Ta vidéo'),
    h('video', { class: 'clip', src: video.url, poster: video.posterUrl, controls: true, playsinline: true, preload: 'metadata' }),
    h('div', { class: 'actions' },
      video.downloadUrl ? h('a', { class: 'btn', href: video.downloadUrl, download: filename }, 'Télécharger la vidéo') : null,
      canShareFiles() ? shareButton(video.downloadUrl || video.url, filename, out, isGone) : null),
    out);
}

// Sur iPhone, « Télécharger » range la vidéo dans Fichiers ; le partage permet « Enregistrer la
// vidéo » dans Photos. Le fichier est d'abord téléchargé (un premier appui), puis partagé (un
// second appui) : Safari n'autorise le partage que juste après un geste de l'utilisateur.
function canShareFiles() {
  try {
    return !!navigator.canShare?.({ files: [new File([''], 'test.mp4', { type: 'video/mp4' })] });
  } catch { return false; }
}

function shareButton(url, filename, out, isGone) {
  let file = null;
  const btn = h('button', { type: 'button', class: 'btn', onclick: async () => {
    if (file) {
      try { await navigator.share({ files: [file], title: 'Ma vidéo de Noël' }); }
      catch (e) { if (e.name !== 'AbortError') out.textContent = 'Partage impossible : utilise « Télécharger la vidéo ».'; }
      return;
    }
    btn.disabled = true;
    out.textContent = 'Préparation de la vidéo…';
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      if (isGone()) return;
      file = new File([blob], filename, { type: blob.type || 'video/mp4' });
      btn.textContent = 'Enregistrer ou partager';
      out.textContent = 'Vidéo prête : appuie sur « Enregistrer ou partager ».';
    } catch {
      out.textContent = 'Préparation impossible : utilise « Télécharger la vidéo ».';
    } finally { btn.disabled = false; }
  } }, 'Préparer pour Photos');
  return btn;
}
