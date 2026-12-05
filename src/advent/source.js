// Source Supabase du calendrier de l'Avent (cadeau.html) : les cases d'un Noël, l'ouverture d'une
// case et les URLs signées de ses médias. La vitrine (demo.html) passe une source fictive de même forme.
//
// supabaseSource(eventId) -> {
//   load()             -> Promise<items>   cases du Noël (rejette sur erreur)
//   markOpened(itemId) -> Promise<string>  date d'ouverture enregistrée (rejette sur erreur)
//   sign(media, base)  -> Promise<médias>  pour la galerie et la visionneuse (rejette sur erreur)
// }
import { sb } from '../lib/supabase.js';
import { mediaFilename } from '../lib/media.js';

const SIGNED_FOR = 6 * 3600; // secondes : de quoi revoir les médias sans recharger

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

export function supabaseSource(eventId) {
  return {
    async load() {
      const { data, error } = await sb.rpc('advent_calendar', { p_event_id: eventId });
      if (error) throw error;
      return data ?? [];
    },
    async markOpened(itemId) {
      const { data, error } = await sb.rpc('mark_advent_opened', { p_item_id: itemId });
      if (error) throw error;
      return data;
    },
    sign: signMedia,
  };
}
