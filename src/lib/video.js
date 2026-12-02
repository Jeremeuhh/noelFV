// Vidéos des participants : vérifications avant l'envoi, chemins et noms de fichier (sans DOM).

export const MAX_VIDEO = 52_428_800; // 50 Mo, la limite du bucket videos
const TYPES = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime' };

export const videoPath = (eventId, userId) => `${eventId}/${userId}.mp4`;

export const megabytes = (n) => (n < 1_048_576
  ? `${Math.max(1, Math.round(n / 1024))} Ko`
  : `${(n / 1_048_576).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`);

// Type accepté par le bucket, d'après le type annoncé par le navigateur ou, à défaut, l'extension.
export function checkVideo(file) {
  const ext = /\.([a-z0-9]+)$/i.exec(file?.name ?? '')?.[1]?.toLowerCase();
  const type = Object.values(TYPES).includes(file?.type) ? file.type : (!file?.type && TYPES[ext]) || '';
  if (!type) return { error: 'Ce fichier n’est pas une vidéo MP4 ou MOV. Convertis-la avec HandBrake (aide ci-dessous).' };
  if (file.size > MAX_VIDEO) {
    return { error: `Cette vidéo fait ${megabytes(file.size)}, le maximum est 50 Mo. Réduis-la avec HandBrake (aide ci-dessous).` };
  }
  if (file.size === 0) return { error: 'Ce fichier est vide.' };
  return { type };
}

// « Noël canadien 2026 » -> « noel-canadien-2026.mp4 »
export function videoFilename(title) {
  const slug = String(title ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return `${slug || 'video-noel'}.mp4`;
}
