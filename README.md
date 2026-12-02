# Noël canadien

Une petite appli web pour organiser un Noël canadien (un Secret Santa) entre amis. Chacun tire quelqu'un au sort et lui offre un cadeau.

C'est un site statique : pas de serveur, pas de compte, pas de base de données. Il tourne en local et sur GitHub Pages. Il y a deux modes :

- Envoi par mail (par défaut). Chacun reçoit un mail perso avec une vidéo choisie par l'organisateur et un bouton « Ouvre ton cadeau ». La page qui s'ouvre montre un paquet : on clique, le couvercle saute, le prénom apparaît. L'organisateur ne voit rien à l'écran, mais c'est lui qui envoie les liens : ce mode repose sur sa parole.
- Sans confiance. Chacun crée une clé sur son téléphone et renvoie un code à l'organisateur. Une étape de plus, mais personne ne peut tricher, pas même l'organisateur.

## Le lancer en local

```sh
npm install        # seulement pour les tests navigateur (Playwright)
npm start          # http://127.0.0.1:4173
```

`npm start` lance `python3 -m http.server`. N'importe quel serveur de fichiers statiques fait l'affaire, à condition de passer par `localhost` ou `127.0.0.1` et pas par `file://`, sinon le navigateur bloque le chiffrement.

Tests :

```sh
npm test           # tirage, chiffrement, et publipostage simulé (aucun mail ne part)
npm run test:e2e   # parcours complets dans Chromium, à 375 et 1280 px, captures dans captures/
```

## Réglages

Tout est dans `src/config.js` :

- `GROUP` : le nom du groupe (« Fracasseurs de vieux »), repris dans les titres, les pages et les mails ;
- `APP_URL` : l'adresse publique de l'appli, utilisée dans les mails. Laisse-la vide : l'appli prend l'adresse où elle est ouverte, ce qui suffit une fois publiée.

## Publier sur GitHub Pages

1. Pousse le dossier sur un dépôt GitHub (branche `main`).
2. Dans *Settings → Pages*, choisis la source *GitHub Actions*.
3. Le workflow `.github/workflows/pages.yml` lance les tests, copie `index.html`, `src/` et `assets/` dans `_site/`, puis publie.

Tous les chemins sont relatifs : le site marche à la racine d'un domaine comme sous `https://<compte>.github.io/<depot>/`.

## Envoyer les mails (mode par défaut)

Ouvre l'appli publiée (pas la version locale, sinon les liens des mails pointeraient vers ton ordinateur), puis :

1. Crée le Noël : prénoms, e-mails, un lien vidéo par personne (YouTube non répertoriée ou Drive), envies, foyers et exclusions. Lance le tirage.
2. Clique « Copier pour Google Sheets » et colle en A1 d'un Google Sheet vide. Le CSV téléchargeable fait la même chose.
3. Dans le Sheet, ouvre *Extensions › Apps Script*, colle le script (« Copier le script ») et enregistre.
4. Exécute `envoyerTest` : tu reçois un mail d'essai au nom de Rudolph, un participant fictif, qui mène à une page de démonstration.
5. Exécute `envoyerTout`. Chacun reçoit son mail, la colonne `envoye` se remplit et les liens sont effacés du Sheet. Relancer n'envoie pas deux fois.

Sans Google Sheets, des boutons « Écrire à… » ouvrent un mail en texte simple déjà rempli, un par personne.

Le mail est fait de tableaux et de styles en ligne, pour Gmail, Apple Mail et Outlook. Une vidéo ne se lit pas dans un mail : le mail montre une vignette cliquable (celle de YouTube, ou `assets/video.jpg` par défaut) et la page du cadeau intègre la vidéo. Un aperçu du mail est dans `captures/apercu-mail.html`. Gmail limite l'envoi à environ 100 mails par jour avec un compte gratuit.

## Ce qui est protégé, et ce qui ne l'est pas

Dans les deux modes, le tirage est uniforme parmi tous les tirages possibles. Il évite les échanges croisés (A offre à B et B offre à A) quand c'est possible, et il explique pourquoi quand les exclusions le rendent impossible. Les données vivent dans le fragment `#…` des liens, que le navigateur n'envoie jamais à un serveur : GitHub ne voit rien. La page interdit toute connexion sortante (`connect-src 'none'`) et n'accepte en cadre que YouTube et Drive.

### Envoi par mail : une protection par la confiance

Chaque lien contient son tirage chiffré (AES-GCM) et sa propre clé. Un lien n'ouvre que son tirage, un lien modifié est refusé, et tous les liens ont la même longueur pour ne rien trahir.

- L'organisateur ne voit aucun résultat à l'écran, et les liens ne s'y affichent jamais : ils partent directement vers le presse-papiers ou le CSV.
- Mais ces liens passent par son Google Sheet (effacés après l'envoi) et restent dans ses « Envoyés ». S'il clique dessus, il triche. Rien ne l'en empêche.
- Un mail transféré révèle le tirage de son destinataire : qui a le lien voit le tirage.

Rendre ce mode inviolable par l'organisateur, sans demander d'étape aux participants, est impossible. Ce que reçoit un participant dépend uniquement de ce que l'organisateur lui envoie, donc l'organisateur peut toujours le refaire de son côté. Deux façons de s'en sortir :

- confier l'envoi à quelqu'un qui ne participe pas (il crée le Noël et envoie les mails à la place de l'organisateur) ;
- passer en mode sans confiance.

### Mode sans confiance : une garantie technique

Chaque participant crée une paire de clés (ECDH P-256) dans son navigateur et renvoie un lien-code qui ne contient que la clé publique. L'organisateur chiffre le tirage pour chacun (HKDF puis AES-GCM), l'appli l'oublie, et un seul lien de tirage circule dans le groupe. Sur un téléphone qui n'a pas la bonne clé, ce lien ne montre rien.

Les limites qui restent :

- Un organisateur qui sait se servir des outils de développement peut lire la mémoire de son navigateur pendant le tirage, ou remplacer la clé d'un ami par la sienne. L'ami s'en apercevrait, car son lien ne s'ouvrirait plus.
- Quelqu'un qui emprunte ton téléphone déverrouillé peut ouvrir le lien. Idem pour la clé de secours : garde-la pour toi.
- Les prénoms, la date et le lieu sont en clair dans les liens. Les listes d'envies passent par l'organisateur.

## Les cas délicats

| Cas | Envoi par mail | Sans confiance |
|---|---|---|
| L'organisateur veut voir le tirage | Il ne voit rien à l'écran, mais peut ouvrir les liens qu'il envoie. | Impossible sans tricher avec les outils de développement. |
| Lien partagé par erreur | Celui qui l'ouvre voit le tirage de cette personne. Refaire le tirage si besoin. | Le lien de tirage ne montre rien sans la clé du téléphone. |
| Refaire le tirage | Nouveau numéro de tirage. Les anciens liens s'ouvrent encore : prévenir tout le monde. | Un téléphone qui a vu le n°2 prévient si on rouvre le n°1. |
| Lien perdu | Chercher le mail. Les liens sont effacés du Sheet après l'envoi, donc sinon il faut refaire le tirage. | Le lien est dans la conversation du groupe. Clé perdue : se réinscrire, puis refaire le tirage. |
| Couples, foyers | Même nom de foyer, ou exclusion « X n'offre pas à Y » dans un sens ou dans les deux. | Pareil. |
| Deux personnes avec la même adresse | Refusé : chacune verrait le tirage de l'autre. | Sans objet. |
| Tirage impossible, ou moins de 3 personnes | Message clair, rien n'est tiré. | Pareil. |

## Idées pour la suite

- Un « notaire » : une personne qui ne participe pas reçoit le fichier d'envoi, pour que l'organisateur puisse jouer sans pouvoir tricher.
- Une messagerie anonyme entre celui qui offre et celui qui reçoit (il faudrait un serveur).
- Des rappels automatiques par mail une semaine avant, via un déclencheur Apps Script.
- Un tirage vérifiable, où chacun peut contrôler que l'organisateur n'a pas triché.
- Un thème sombre.
