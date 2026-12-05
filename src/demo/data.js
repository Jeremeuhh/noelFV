// Données fictives de la vitrine (demo.html) : un Noël, un destinataire de tirage, et les cases d'un
// calendrier de l'Avent dont les médias sont les fichiers légers de public/demo/. Aucun appel réseau
// hors du site : demoSource() a la forme de supabaseSource() (src/advent/source.js).
import { mediaFilename } from '../lib/media.js';

const BASE = `${import.meta.env.BASE_URL}demo/`;
const DAY = 86_400_000;

export const DEMO_EVENT = {
  title: 'Noël 2026 chez Mamie',
  date: '2026-12-24T19:00:00',
  place: 'Chez Mamie, à Annecy',
  budget: '30 €',
  message: 'On échange les cadeaux après la bûche.',
};

export const DEMO_RECIPIENT = {
  name: 'Chloé',
  wishes: 'Un roman policier, du thé fumé et des chaussettes en laine (pointure 38).',
};

// Fichiers de public/demo/ (générés par scripts/demo-media.mjs).
const photo = (n, width = 1200, height = 900) => ({ kind: 'image', mime: 'image/jpeg', path: `photo-${n}.jpg`, width, height });
const clip = { kind: 'video', mime: 'video/mp4', path: 'clip.mp4', poster_path: 'clip-poster.jpg', width: 640, height: 360 };

export const DEMO_CLIP = { url: `${BASE}clip.mp4`, posterUrl: `${BASE}clip-poster.jpg` };

// Cases autour d'aujourd'hui : déjà ouvertes, à ouvrir, vide, puis fermées.
function freshItems(now = Date.now()) {
  const at = (days) => new Date(Math.floor((now + days * DAY) / 3_600_000) * 3_600_000).toISOString();
  const open = (days) => at(days + 0.01);
  return [
    { id: 'demo-1', unlock_at: at(-5), title: 'Le sapin est monté', unlocked: true, opened_at: open(-5), media: [photo(1), photo(2), clip] },
    { id: 'demo-2', unlock_at: at(-4), title: '', unlocked: true, opened_at: open(-4), media: [photo(3, 900, 1200)] },
    { id: 'demo-3', unlock_at: at(-3), title: 'Les biscuits de Mamie', unlocked: true, opened_at: open(-3), media: [photo(4), photo(5), photo(1)] },
    { id: 'demo-4', unlock_at: at(-2), title: '', unlocked: true, opened_at: null, media: [] },
    { id: 'demo-5', unlock_at: at(-1), title: 'Une chanson de Noël', unlocked: true, opened_at: null, media: [clip, photo(2)] },
    { id: 'demo-6', unlock_at: at(-0.05), title: 'La case du jour', unlocked: true, opened_at: null, media: [photo(5), photo(3, 900, 1200), clip] },
    ...[1, 2, 3, 4, 5, 6].map((d) => ({ id: `demo-${6 + d}`, unlock_at: at(d), title: null, unlocked: false, opened_at: null, media: null })),
  ];
}

// Source fictive du calendrier. reset() remet les cases dans leur état de départ (bouton Rejouer).
export function demoSource({ delay = 250 } = {}) {
  let items = freshItems();
  const wait = () => new Promise((r) => setTimeout(r, delay));
  return {
    get items() { return items; },
    reset() { items = freshItems(); },
    async load() {
      // Page restée ouverte : une case fermée dont la date passe se débloque, comme en vrai.
      for (const it of items) {
        if (!it.unlocked && Date.parse(it.unlock_at) <= Date.now()) Object.assign(it, { unlocked: true, media: [photo(4)] });
      }
      return items;
    },
    async markOpened(itemId) {
      await wait();
      const at = new Date().toISOString();
      const it = items.find((i) => i.id === itemId);
      if (it) it.opened_at = at;
      return at;
    },
    async sign(media, base) {
      await wait();
      return media.map((m, i) => {
        const filename = mediaFilename(base, i + 1, m.mime);
        const url = `${BASE}${m.path}`;
        return {
          kind: m.kind, mime: m.mime, width: m.width, height: m.height, filename,
          url, posterUrl: m.poster_path ? `${BASE}${m.poster_path}` : undefined, downloadUrl: url,
        };
      });
    },
  };
}
