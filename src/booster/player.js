// Lecteur vidéo : la carte s'agrandit en <dialog>, avec « Télécharger » et, sur iOS, « Enregistrer ».
import { gsap } from 'gsap';

export const isIOS = () =>
  /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// Téléchargement complet du fichier, avec la progression en pourcentage quand la taille est connue.
async function fetchBlob(url, signal, onProgress) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get('content-type') || 'video/mp4';
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) return res.blob();
  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress(Math.min(99, Math.floor((received / total) * 100)));
  }
  return new Blob(chunks, { type });
}

/**
 * dialog : le <dialog class="nc-player"> du gabarit ; trigger : le bouton de la carte vidéo.
 * reduced() : true si l'utilisateur préfère moins d'animations.
 */
export function createPlayer({ dialog, trigger, video, reduced }) {
  const panel = dialog.querySelector('.nc-player__panel');
  const videoEl = dialog.querySelector('video');
  const closeBtn = dialog.querySelector('.nc-player__close');
  const download = dialog.querySelector('.nc-player__download');
  const save = dialog.querySelector('.nc-player__save');
  const status = dialog.querySelector('.nc-player__status');

  const fileUrl = video.downloadUrl || video.url;
  const filename = video.filename || 'video-noel.mp4';
  download.href = fileUrl;
  download.download = filename;
  if (video.posterUrl) videoEl.poster = video.posterUrl;
  save.hidden = !isIOS();

  let tween = null;
  let blob = null;
  let loading = null;
  let lastStep = -1;
  const say = (text) => {
    status.textContent = text;
  };

  // Transformation qui ramène le panneau sur le rectangle de la carte.
  function towards(rect) {
    const box = panel.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2 - (box.left + box.width / 2),
      y: rect.top + rect.height / 2 - (box.top + box.height / 2),
      scaleX: rect.width / box.width,
      scaleY: rect.height / box.height,
    };
  }

  function open() {
    if (dialog.open) return;
    const from = trigger.getBoundingClientRect();
    // La vidéo ne se charge qu'à la première ouverture (preload="metadata" ensuite).
    if (!videoEl.getAttribute('src')) videoEl.src = video.url;
    dialog.showModal();
    tween?.kill();
    tween = reduced()
      ? gsap.fromTo(panel, { opacity: 0 }, { opacity: 1, duration: 0.2, clearProps: 'opacity' })
      : gsap.fromTo(
          panel,
          { ...towards(from), opacity: 0.35 },
          { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1, duration: 0.5, ease: 'power3.out', clearProps: 'transform,opacity' },
        );
  }

  function close() {
    if (!dialog.open) return;
    videoEl.pause();
    tween?.kill();
    gsap.set(panel, { clearProps: 'transform' }); // mesure juste, même si l'ouverture n'était pas finie
    const done = () => dialog.close();
    tween = reduced()
      ? gsap.to(panel, { opacity: 0, duration: 0.15, onComplete: done })
      : gsap.to(panel, { ...towards(trigger.getBoundingClientRect()), opacity: 0, duration: 0.35, ease: 'power2.in', onComplete: done });
  }

  const onClosed = () => {
    tween?.kill();
    gsap.set(panel, { clearProps: 'all' });
    videoEl.pause();
    trigger.focus({ preventScroll: true });
  };
  const onCancel = (e) => {
    e.preventDefault();
    close();
  };
  // Un clic sur le fond (hors du panneau) ferme le lecteur, mais pas un glissé
  // commencé dans le panneau (curseur de la vidéo) et relâché sur le fond.
  let downOnBackdrop = false;
  const onDown = (e) => {
    downOnBackdrop = e.target === dialog;
  };
  const onBackdrop = (e) => {
    if (e.target === dialog && downOnBackdrop) close();
  };

  // iOS n'enregistre pas une vidéo dans Photos depuis un lien : on passe par la feuille de partage.
  // navigator.share doit suivre de près un geste ; si le téléchargement a été long, un second appui le relance.
  const aborter = new AbortController();
  async function share() {
    const file = new File([blob], filename, { type: blob.type || 'video/mp4' });
    if (!navigator.canShare?.({ files: [file] })) {
      download.click();
      return;
    }
    try {
      await navigator.share({ files: [file], title: filename });
      say('');
    } catch (err) {
      if (err?.name === 'AbortError') return; // partage annulé par l'utilisateur
      if (err?.name === 'NotAllowedError') {
        say('Vidéo prête : touche « Enregistrer la vidéo » pour ouvrir le menu de partage.');
        return;
      }
      download.click();
    }
  }
  async function onSave() {
    if (blob) {
      share();
      return;
    }
    if (loading) return;
    save.disabled = true;
    say('Préparation de la vidéo…');
    loading = fetchBlob(fileUrl, aborter.signal, (pct) => {
      const step = Math.floor(pct / 10);
      if (step !== lastStep) {
        lastStep = step;
        say(`Préparation de la vidéo… ${pct} %`);
      }
    });
    try {
      blob = await loading;
      save.textContent = 'Enregistrer la vidéo';
      if (navigator.userActivation?.isActive) share();
      else say('Vidéo prête : touche « Enregistrer la vidéo », puis choisis « Enregistrer la vidéo » dans le menu.');
    } catch (err) {
      if (err?.name !== 'AbortError') say('La vidéo n’a pas pu être préparée. Utilise « Télécharger ».');
    } finally {
      loading = null;
      save.disabled = false;
    }
  }

  trigger.addEventListener('click', open);
  closeBtn.addEventListener('click', close);
  save.addEventListener('click', onSave);
  dialog.addEventListener('cancel', onCancel);
  dialog.addEventListener('close', onClosed);
  dialog.addEventListener('pointerdown', onDown);
  dialog.addEventListener('click', onBackdrop);

  return {
    open,
    close,
    destroy() {
      aborter.abort();
      tween?.kill();
      trigger.removeEventListener('click', open);
      closeBtn.removeEventListener('click', close);
      save.removeEventListener('click', onSave);
      dialog.removeEventListener('cancel', onCancel);
      dialog.removeEventListener('close', onClosed);
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('click', onBackdrop);
      if (dialog.open) dialog.close();
      videoEl.removeAttribute('src');
      videoEl.load(); // coupe le téléchargement en cours
    },
  };
}
