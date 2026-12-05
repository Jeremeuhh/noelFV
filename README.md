# Noël canadien

Une petite appli web pour organiser un Noël canadien (un Secret Santa) entre amis. Chacun tire quelqu'un au sort et lui offre un cadeau.

- **Inscription** par le lien d'invitation de l'organisateur : prénom, email, mot de passe. Un mail confirme l'adresse, puis l'organisateur valide l'inscription.
- **Organisation** (page *Organiser*) : détails du Noël, lien d'invitation, foyers et exclusions, tirage, retardataires, calendrier de l'Avent. Le tirage est calculé dans le navigateur de l'organisateur (`src/draw.js`), puis vérifié et enregistré par la base. Les paires ne s'affichent jamais.
- **Calendrier de l'Avent** : chaque case se débloque à sa date et à son heure (heure de Paris), s'ouvre comme un paquet et révèle des photos et des vidéos communes à tous, à voir en grand, télécharger ou enregistrer sur le téléphone.
- **Grand cadeau** : le jour du tirage, on ouvre le paquet et on découvre à qui on offre, ses envies et les détails du Noël. Le lien du mail « Le tirage est fait » (`cadeau.html?e=…`) mène au calendrier, le grand cadeau en tête tant qu'il n'est pas ouvert.

Stack : [Vite](https://vite.dev) (site multi-pages servi sous `/noelFV/`), [Supabase](https://supabase.com) (comptes, Postgres avec RLS, stockage privé des photos et vidéos, Edge Functions), GitHub Pages.

## Le lancer en local

Crée `.env.local` à la racine. Ce fichier est ignoré par git : ne le commite jamais.

```sh
VITE_SUPABASE_URL=https://<ref>.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_…   # clé publique, elle finit dans le site
# Local uniquement, sans préfixe VITE_ (donc jamais dans le site) : tests e2e et SQL
SUPABASE_SERVICE_ROLE_KEY=…
SUPABASE_DB_PASSWORD=…
# SMTP Gmail, lu par `npx supabase config push` (voir Mails)
SMTP_GMAIL_USER=…@gmail.com
SMTP_GMAIL_APP_PASSWORD=…
```

```sh
npm install
npm run dev        # http://localhost:5173/noelFV/
```

Tests :

```sh
npm test           # tirage, préparation du tirage, invitations, médias, heure de Paris, formats
npm run test:e2e   # parcours complets dans Chromium sans fenêtre, à 375 et 1280 px
npm run test:db    # RLS et RPC sur la base distante, dans une transaction annulée
E2E_BASE_URL=https://jeremeuhh.github.io/noelFV/ npm run test:e2e  # mêmes parcours sur le site publié
npm run test:booster  # animation d'ouverture du cadeau, sur sa page de démo (ffmpeg requis)
```

Les tests e2e tournent contre le build (`vite preview`, port 4174) et le vrai projet Supabase. Chaque fichier crée ses comptes et son Noël de test avec la clé secrète locale, puis les supprime. Aucun vrai mail ne part : l'inscription et le mot de passe oublié sont simulés, et les liens des mails sont créés avec `generateLink` (qui n'envoie rien) puis ouverts dans un navigateur vierge.

## Devenir organisateur

Inscris-toi normalement par un lien d'invitation, confirme ton adresse, puis donne-toi le rôle d'organisateur (une seule fois) :

```sh
npx supabase db query --remote --yes "update public.profiles set is_admin = true where email = '<ton email>';"
```

Le lien *Organiser* apparaît après rechargement.

## Base de données

Tout est dans `supabase/` : la configuration (`config.jsonc`, envoyée par `npx supabase config push`), les migrations (`npx supabase db push --remote`), les tests SQL et l'Edge Function `notify-drawn`.

- `assignments` (qui offre à qui) n'a aucune policy : aucun compte, organisateur compris, ne peut la lire.
- `my_assignment` ne renvoie que le destinataire de celui qui la demande, une fois le tirage fait et la date d'ouverture passée.
- `admin_save_draw` refuse un tirage incomplet, où quelqu'un se tire lui-même, ou qui ne respecte pas un foyer ou une exclusion.
- `admin_add_latecomer` insère un retardataire en ne changeant qu'un seul cadeau, de préférence un cadeau pas encore ouvert.
- `draw_progress` donne à l'organisateur des compteurs (validés, ouverts, cases remplies), jamais de paire.
- `advent_calendar` ne livre d'une case fermée que sa date : ni titre ni médias. Les photos et vidéos sont dans un bucket privé ; un participant validé n'obtient que celles des cases débloquées, par des URL signées valables 6 heures. `mark_advent_opened` note la première ouverture (l'organisateur voit combien ont ouvert chaque case).

## Calendrier de l'Avent

Dans *Organiser › Calendrier de l'Avent*, l'organisateur crée les cases (date et heure de déblocage, heure de Paris, titre facultatif), puis y glisse des photos et des vidéos, plusieurs à la fois. Il peut les réordonner, les retirer, changer la date d'une case ou la supprimer.

- **Photos** : JPEG, PNG, WebP ou GIF. Elles sont réduites à 2560 px et réencodées dans le navigateur (WebP, sinon JPEG), ce qui retire leurs métadonnées, position GPS comprise. Les GIF restent tels quels. Une photo HEIC d'iPhone passe dans Safari ; ailleurs, un message demande de l'exporter en JPEG.
- **Vidéos** : MP4 ou MOV, 50 Mo au plus. Vise du 720p H.264 de moins de 45 Mo. Si la vidéo est trop lourde : [HandBrake](https://handbrake.fr/), préréglage *General › Fast 720p30*, format MP4. L'envoi se fait en TUS : il reprend où il s'était arrêté si la connexion coupe. Une affiche est tirée de la première image quand le navigateur sait lire la vidéo.

## Mails

- Les mails de confirmation et de mot de passe oublié partent par Gmail (mot de passe d'application, port 465), en français aux couleurs du site (`supabase/templates/`), 30 par heure au plus.
- Leur lien est au format `…/confirmation.html?token_hash=…&type=email` (ou `mot-de-passe.html…&type=recovery`) : c'est la page qui vérifie le jeton. Le lien marche donc dans un autre navigateur que celui de l'inscription (inscription dans Snapchat, mail ouvert dans Gmail ou Safari), et un antivirus qui ouvre les liens à l'avance ne le consomme pas.
- Dépannage, si le mail n'arrive pas : dans *Organiser › Participants*, le bouton *Lien de réinitialisation* crée un lien de mot de passe à usage unique (24 h) à transmettre soi-même. C'est l'Edge Function `supabase/functions/admin-reset-link`, réservée aux organisateurs ; elle n'envoie aucun mail (`npx supabase functions deploy admin-reset-link --use-api --no-verify-jwt`).
- Les réglages sont dans `supabase/config.jsonc`. L'adresse et le mot de passe viennent de `.env.local` (`SMTP_GMAIL_USER`, `SMTP_GMAIL_APP_PASSWORD`) : charge-le avant `config push`, sinon le SMTP recevrait des valeurs vides.

  ```sh
  set -a; . ./.env.local; set +a; npx supabase config push --yes
  ```

- Le mail « c'est tiré » passe par l'Edge Function `supabase/functions/notify-drawn`, avec le même compte Gmail. Ses secrets et sa commande de déploiement sont en tête du fichier. Le bouton *Prévenir tout le monde par mail* apparaît quand la variable de dépôt `VITE_NOTIFY_DRAWN` vaut `on`.

## Publier sur GitHub Pages

1. Dans *Settings › Secrets and variables › Actions › Variables*, crée `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` (clé publique), plus `VITE_NOTIFY_DRAWN=on` si la fonction de mail est déployée.
2. Dans *Settings › Pages*, choisis la source *GitHub Actions*.
3. Dans Supabase, *Authentication › URL Configuration* : *Site URL* = `https://<compte>.github.io/noelFV/`. Les redirections autorisées contiennent déjà `https://jeremeuhh.github.io/noelFV/**`.
4. Pousse sur `main`. Le workflow `.github/workflows/pages.yml` lance les tests, construit `dist/` et publie.

La page impose une CSP stricte : scripts et styles du site seulement, connexions et médias limités au projet Supabase.

## Ce qui est protégé, et ce qui ne l'est pas

- Personne ne voit le tirage des autres dans l'appli, pas même l'organisateur : la base ne renvoie à chacun que son propre destinataire.
- Le tirage est uniforme parmi tous les tirages possibles. Il évite les échanges croisés (A offre à B et B offre à A) quand c'est possible.
- Le lien d'invitation permet seulement de demander à participer : l'organisateur valide chaque inscription. La base ne garde qu'une empreinte du code ; le lien en clair reste sur l'appareil de l'organisateur, qui peut en créer un nouveau à tout moment (l'ancien cesse alors de marcher).

Les limites qui restent :

- Le tirage est calculé dans le navigateur de l'organisateur. Un organisateur qui sait se servir des outils de développement peut lire les paires à ce moment-là. Pour s'en prémunir, confie le bouton *Lancer le tirage* à quelqu'un qui ne participe pas.
- Le propriétaire du projet Supabase peut lire toute la base depuis le tableau de bord.
- Un organisateur peut créer un lien de mot de passe pour n'importe quel participant (dépannage), donc entrer dans son compte. Le compte ne montre pourtant que le destinataire de ce participant.
- Une URL signée de photo ou de vidéo transférée à quelqu'un marche jusqu'à son expiration (6 heures).

## Les cas délicats

| Cas | Ce qui se passe |
|---|---|
| Retardataire | Le lien d'invitation marche encore après le tirage (sauf si les inscriptions sont fermées). L'organisateur le valide, puis *Ajouter au tirage* : un seul cadeau change de destinataire. |
| Refaire le tirage | *Relancer le tirage* demande confirmation et dit combien de cadeaux ont déjà été ouverts. Tout le monde reçoit un nouveau destinataire. |
| Quelqu'un se retire après le tirage | *Retirer*, puis relancer le tirage. |
| Mot de passe oublié | Lien *Mot de passe oublié* sur la page de connexion. |
| Couples, foyers | Même nom de foyer, ou exclusion « X n'offre pas à Y » dans un sens ou dans les deux. |
| Tirage impossible, ou moins de 3 personnes | Message clair, rien n'est tiré. |
| Date d'ouverture | Facultative : avant cette date, le destinataire n'est pas visible. Le calendrier suit les dates de ses propres cases. |

## Idées pour la suite

- Une messagerie anonyme entre celui qui offre et celui qui reçoit.
- Des rappels automatiques par mail une semaine avant.
- Un tirage vérifiable, où chacun peut contrôler que l'organisateur n'a pas triché.
- Un thème sombre.
