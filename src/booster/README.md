# Module booster : ouverture du cadeau

Le paquet-cadeau se déchire d'un glissé sur la bande du haut. Le paquet tombe, puis deux cartes
sortent et se retournent : le destinataire avec l'événement, et la vidéo.

```js
import { mountBooster } from './booster/booster.js';

const booster = mountBooster(container, {
  recipient: { name: 'Chloé', wishes: 'Un roman policier…' },
  event: { title: 'Noël canadien 2026', date: '2026-12-24T19:00:00', place: 'Chez Mamie', budget: '30 €', message: '…' },
  video: { url, posterUrl, downloadUrl, filename }, // ou null : « Ta vidéo arrive bientôt »
  alreadyOpened: false, // true : cartes visibles d'emblée, avec « Rejouer l'ouverture »
  onOpened: () => {}, // une seule fois, à la fin de la première ouverture
});
booster.destroy();
```

## Intégration

- `booster.js` importe `booster.css` (Vite), `gsap` et `canvas-confetti`. Poids ajouté : environ 43 Ko gzip, CSS compris.
- Tous les styles sont sous `.nc-booster`. La palette est recopiée de `src/style.css` dans des variables `--nc-*`.
- CSP : la vidéo et l'affiche demandent `media-src` et `img-src` vers le Storage. Le bouton « Enregistrer » d'iOS fait un `fetch` du fichier : il faut aussi `connect-src`. Les confettis tournent sans worker, `blob:` est inutile. Le gabarit n'utilise aucun attribut `style`.
- `downloadUrl` : sur une autre origine, `<a download>` est ignoré. Il faut donc une URL signée avec `{ download: filename }` (en-tête `Content-Disposition: attachment`).

## Démo et tests

```sh
node src/booster/demo/make-media.mjs   # vidéo de démo (ffmpeg, ignorée par git)
npx vite                               # puis http://localhost:5173/booster-demo.html
npx playwright test -c e2e/booster.config.js
```

Variantes de la démo : `?opened`, `?long`, `?noposter`, `?novideo`.

## Limites connues

- iOS : une page web ne peut pas écrire directement dans Photos. « Enregistrer » télécharge le fichier puis ouvre la feuille de partage, où l'on choisit « Enregistrer la vidéo ». Si le téléchargement dure plus longtemps que le geste ne reste valable, il faut appuyer une seconde fois. Sans `navigator.canShare({ files })`, le bouton se rabat sur le téléchargement.
- Le gyroscope exige HTTPS. Sur iOS, il faut toucher « Activer l'inclinaison » ; un refus reste mémorisé par Safari jusqu'au prochain redémarrage de l'app. Sans gyroscope, le paquet s'incline seulement pendant la déchirure.
- Le son Web Audio ne démarre qu'après un geste. Sur iOS, le bouton silencieux du téléphone le coupe.
- Les vibrations ne fonctionnent que sur Android : iOS n'a pas `navigator.vibrate`.
