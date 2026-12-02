// Envoi d'une vidéo dans le bucket privé videos en TUS (reprise après coupure, progression), par
// l'hôte Storage direct recommandé par Supabase pour les gros fichiers. Réservé à l'admin (RLS).
import * as tus from 'tus-js-client';
import { sb } from './supabase.js';

const api = import.meta.env.VITE_SUPABASE_URL;
const endpoint = `${api.replace('.supabase.co', '.storage.supabase.co')}/storage/v1/upload/resumable`;

export async function uploadVideo(file, objectName, contentType, onProgress = () => {}) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) throw Object.assign(new Error('Connexion requise.'), { code: '42501' });
  return new Promise((resolve, reject) => {
    const upload = new tus.Upload(file, {
      endpoint,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: {
        authorization: `Bearer ${session.access_token}`,
        apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        'x-upsert': 'true', // remplacer la vidéo existante
      },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      metadata: { bucketName: 'videos', objectName, contentType, cacheControl: '3600' },
      chunkSize: 6 * 1024 * 1024, // taille imposée par Supabase
      onProgress: (sent, total) => onProgress(total ? sent / total : 0),
      onSuccess: () => resolve(),
      onError: (err) => reject(uploadError(err)),
    });
    upload.findPreviousUploads().then((previous) => {
      if (previous.length) upload.resumeFromPreviousUpload(previous[0]);
      upload.start();
    }, reject);
  });
}

function uploadError(err) {
  const status = err?.originalResponse?.getStatus?.();
  const fail = (text) => Object.assign(new Error(text), { code: 'app' });
  if (status === 413) return fail('Vidéo trop lourde pour le stockage (50 Mo maximum).');
  if (status === 401 || status === 403) return Object.assign(new Error('Envoi refusé.'), { code: '42501' });
  return fail('L’envoi a échoué. Vérifie ta connexion et réessaie : il reprendra où il s’était arrêté.');
}
