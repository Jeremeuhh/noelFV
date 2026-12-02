// Démo du module avec des données fictives (booster-demo.html).
// Variantes : ?opened, ?long, ?noposter, ?novideo
import { mountBooster } from '../booster.js';

const q = new URLSearchParams(location.search);
const videoUrl = new URL('./media/demo.mp4', import.meta.url).href;
const posterUrl = new URL('./media/poster.jpg', import.meta.url).href;

const long = q.has('long');
const opts = {
  recipient: {
    name: long ? 'Marie-Bérénice de La Tour-Vaillancourt' : 'Chloé',
    wishes: long
      ? 'Un roman policier qui se passe à la montagne.\nDu thé fumé, en vrac.\nDes chaussettes en laine, pointure 38, plutôt vertes ou rouges.\nUn carnet à pages blanches.\nEt surtout pas de bougie parfumée !'
      : 'Un roman policier, du thé fumé et des chaussettes en laine (pointure 38).',
  },
  event: {
    title: 'Noël canadien 2026',
    date: '2026-12-24T19:00:00',
    place: long ? 'Chez Mamie, 12 chemin des Sapins, Annecy-le-Vieux (sonner deux fois)' : 'Chez Mamie, à Annecy',
    budget: '30 €',
    message: long
      ? 'On échange les cadeaux après la bûche. Pense à emballer le tien et à écrire le prénom dessus : il y aura beaucoup de paquets !'
      : 'On échange les cadeaux après la bûche.',
  },
  video: q.has('novideo')
    ? null
    : {
        url: videoUrl,
        posterUrl: q.has('noposter') ? undefined : posterUrl,
        downloadUrl: videoUrl,
        filename: 'video-noel-chloe.mp4',
      },
  alreadyOpened: q.has('opened'),
  onOpened: () => {
    window.__booster.opened += 1;
  },
};

window.__booster = { opened: 0, opts };
window.__booster.handle = mountBooster(document.getElementById('booster'), opts);

if (opts.video) {
  fetch(videoUrl, { method: 'HEAD' }).then((res) => {
    if (!res.ok || !res.headers.get('content-type')?.startsWith('video/')) document.getElementById('demo-media').hidden = false;
  });
}
