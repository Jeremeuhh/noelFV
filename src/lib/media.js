// Médias du calendrier de l'Avent : tri des fichiers déposés, compression des photos dans le
// navigateur (canvas, WebP ou JPEG à 85 %, 2560 px au plus sur le grand côté), affiche des vidéos,
// chemins Storage et noms de fichier. Les fonctions pures (sans DOM) sont testées dans tests/media.test.js.
import { MAX_VIDEO, megabytes } from './video.js';

export const MAX_SIDE = 2560;
export const QUALITY = 0.85;
const POSTER_SIDE = 1280;

const EXT_OF = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/quicktime': 'mov' };
const MIME_OF = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  heic: 'image/heic', heif: 'image/heif', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime',
};
const HEIC = 'Cette photo est au format HEIC, que ce navigateur ne sait pas lire : exporte la photo en JPEG puis dépose-la à nouveau.';

export const extFor = (mime) => EXT_OF[mime] ?? 'bin';

// Nature d'un fichier déposé : { kind: 'image'|'video', mime, heic? } ou { error }.
export function classify(file) {
  const name = file?.name ?? 'fichier';
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  const mime = (file?.type && file.type !== 'application/octet-stream' ? file.type : MIME_OF[ext]) || '';
  if (!file?.size) return { error: `« ${name} » est vide.` };
  if (/^image\/hei[cf]$/.test(mime)) return { kind: 'image', mime, heic: true };
  if (mime.startsWith('image/') && EXT_OF[mime]) {
    if (mime === 'image/gif' && file.size > MAX_VIDEO) return { error: `« ${name} » fait ${megabytes(file.size)} : 50 Mo au plus.` };
    return { kind: 'image', mime };
  }
  if (mime === 'video/mp4' || mime === 'video/quicktime') {
    if (file.size > MAX_VIDEO) {
      return { error: `« ${name} » fait ${megabytes(file.size)}, le maximum est 50 Mo. Réduis-la avec HandBrake (aide ci-dessous).` };
    }
    return { kind: 'video', mime };
  }
  return { error: `« ${name} » n’est ni une photo (JPEG, PNG, WebP, GIF) ni une vidéo (MP4, MOV).` };
}

// Dimensions réduites pour que le grand côté ne dépasse pas max (jamais agrandies).
export function scaleTo(width, height, max = MAX_SIDE) {
  const k = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

// <event_id>/advent/<item_id>/<media_id>.<ext> ; affiche : <media_id>-poster.jpg
export const mediaPath = (eventId, itemId, mediaId, mime) => `${eventId}/advent/${itemId}/${mediaId}.${extFor(mime)}`;
export const posterPath = (eventId, itemId, mediaId) => `${eventId}/advent/${itemId}/${mediaId}-poster.jpg`;

// « noel-canadien-12-dec-2.jpg » : nom proposé au téléchargement.
export function mediaFilename(base, index, mime) {
  const slug = String(base ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'noel';
  return `${slug}-${index}.${extFor(mime)}`;
}

const toBlob = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

// Photo -> { blob, mime, width, height }, prête à envoyer. Les GIF restent tels quels (animation).
// Lève une erreur au message clair si le navigateur ne sait pas décoder la photo (HEIC hors Safari).
export async function compressImage(file, { heic = false } = {}) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw Object.assign(new Error(heic ? HEIC : `« ${file.name} » est illisible : exporte la photo en JPEG puis réessaie.`), { code: 'app' });
  }
  const { width, height } = scaleTo(bitmap.width, bitmap.height);
  if (file.type === 'image/gif') {
    bitmap.close();
    return { blob: file, mime: 'image/gif', width: Math.min(width, 10000), height: Math.min(height, 10000) };
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, width, height);
  let blob = await toBlob(canvas, 'image/webp', QUALITY);
  if (blob?.type !== 'image/webp') { // Safari ancien : pas d'encodeur WebP -> JPEG sur fond blanc
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    blob = await toBlob(canvas, 'image/jpeg', QUALITY);
  }
  bitmap.close();
  // Déjà petite et déjà dans un format accepté : on garde l'original s'il est plus léger.
  const original = !heic && EXT_OF[file.type] && width === bitmap.width && height === bitmap.height;
  if (original && file.size <= blob.size) return { blob: file, mime: file.type, width, height };
  return { blob, mime: blob.type, width, height };
}

// Vidéo -> { width, height, poster: Blob|null }. Affiche prise vers la première seconde ; null si le
// navigateur ne sait pas décoder la vidéo (HEVC sur Chrome, par exemple) : la vidéo part quand même.
export function videoInfo(file, timeout = 8000) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    let done = false;
    const finish = (out) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      v.removeAttribute('src');
      v.load();
      URL.revokeObjectURL(url);
      resolve(out);
    };
    const timer = setTimeout(() => finish({ width: v.videoWidth || null, height: v.videoHeight || null, poster: null }), timeout);
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.addEventListener('error', () => finish({ width: null, height: null, poster: null }));
    v.addEventListener('loadedmetadata', () => { v.currentTime = Math.min(1, (v.duration || 0) / 3); });
    v.addEventListener('seeked', async () => {
      const { videoWidth: w, videoHeight: h } = v;
      if (!w || !h) return finish({ width: null, height: null, poster: null });
      const size = scaleTo(w, h, POSTER_SIDE);
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      canvas.getContext('2d').drawImage(v, 0, 0, size.width, size.height);
      finish({ width: w, height: h, poster: await toBlob(canvas, 'image/jpeg', 0.8) });
    });
    v.src = url;
  });
}
