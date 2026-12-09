# Noël canadien

Une petite appli web pour organiser un Noël canadien (un Secret Santa) entre amis. Chacun tire quelqu'un au sort et lui offre un cadeau.

- **Inscription** par le lien d'invitation de l'organisateur : prénom, email, mot de passe. Un mail confirme l'adresse, puis l'organisateur valide l'inscription.
- **Organisation** (page *Organiser*) : détails du Noël, lien d'invitation, foyers et exclusions, tirage, retardataires, calendrier de l'Avent. Le tirage est calculé dans le navigateur de l'organisateur (`src/draw.js`), puis vérifié et enregistré par la base. Les paires ne s'affichent jamais.
- **Calendrier de l'Avent** : chaque case se débloque à sa date et à son heure (heure de Paris), s'ouvre comme un paquet et révèle le petit mot de l'organisateur, puis des photos et des vidéos communes à tous, à voir en grand, télécharger ou enregistrer sur le téléphone. À chaque déblocage, un mail « Une nouvelle surprise t'attend » prévient les participants.
- **À qui j'offre** : une fois le tirage fait, chacun apprend à qui **il offre** son cadeau. Le mail du tirage le dit directement (« Tu offres ton cadeau à : … », avec ses envies, le budget, la date et le lieu) ; sur le site, le paquet « Découvrir à qui j'offre » révèle le même nom, avec ses envies toujours à jour. Le lien du mail (`cadeau.html?e=…#tirage`) met le tirage en tête de page.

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
node scripts/test-notify.mjs  # Edge Function notify-advent déployée (mails vers des alias de l'adresse d'envoi seulement)
npm run test:booster  # animation de révélation du tirage, sur sa page de démo (ffmpeg requis)
```

Les tests e2e tournent contre le build (`vite preview`, port 4174) et le vrai projet Supabase. Chaque fichier crée ses comptes et son Noël de test avec la clé secrète locale, puis les supprime. Aucun vrai mail ne part : l'inscription et le mot de passe oublié sont simulés, les liens des mails sont créés avec `generateLink` (qui n'envoie rien) puis ouverts dans un navigateur vierge, et l'aperçu du mail d'une case est intercepté. Les comptes de test sont en `@example.test` : le mail des cases les saute. `e2e/calendrier3d.spec.js` et `e2e/message3d.spec.js` prennent Chromium complet (`channel: 'chromium'`) pour avoir le vrai GPU ; sans WebGL matériel, ils sont sautés.

## Devenir organisateur

Inscris-toi normalement par un lien d'invitation, confirme ton adresse, puis donne-toi le rôle d'organisateur (une seule fois) :

```sh
npx supabase db query --remote --yes "update public.profiles set is_admin = true where email = '<ton email>';"
```

Le lien *Organiser* apparaît après rechargement.

## Base de données

Tout est dans `supabase/` : la configuration (`config.jsonc`, envoyée par `npx supabase config push`), les migrations (`npx supabase db push --remote`), les tests SQL et les Edge Functions (`notify-drawn`, `notify-advent`, `admin-reset-link`).

- `assignments` (qui offre à qui) n'a aucune policy : aucun compte, organisateur compris, ne peut la lire.
- `my_assignment` ne renvoie que le destinataire de celui qui la demande, une fois le tirage fait et la date d'ouverture passée.
- `admin_save_draw` refuse un tirage incomplet, où quelqu'un se tire lui-même, ou qui ne respecte pas un foyer ou une exclusion.
- `admin_add_latecomer` insère un retardataire en ne changeant qu'un seul cadeau, de préférence un cadeau pas encore ouvert.
- `draw_progress` donne à l'organisateur des compteurs (validés, ouverts, cases remplies), jamais de paire.
- `advent_calendar` ne livre d'une case fermée que sa date : ni titre, ni petit mot, ni médias. Les photos et vidéos sont dans un bucket privé ; un participant validé n'obtient que celles des cases débloquées, par des URL signées valables 6 heures. `mark_advent_opened` note la première ouverture (l'organisateur voit combien ont ouvert chaque case).
- `advent_notify_claim`, `advent_notify_recipients`, `advent_notify_mark` et `advent_notify_release` forment la file du mail des cases, réservée à la clé secrète (Edge Function). `advent_notifications` garde un statut par case et par destinataire ; ni les participants ni l'organisateur ne la lisent.

## Calendrier de l'Avent

Dans *Organiser › Calendrier de l'Avent*, l'organisateur crée les cases (date et heure de déblocage, heure de Paris, titre et petit mot facultatifs), puis y glisse des photos et des vidéos, plusieurs à la fois. Il peut les réordonner, les retirer, changer le titre ou le petit mot d'une case, ou la supprimer.

- **Changer la date** : la date en tête de chaque case (« 7 déc. à 8 h ✎ Changer la date ») est un bouton. Un clic ouvre la date et l'heure, la case se replace dans l'ordre une fois enregistrée, et le message dit quand elle se débloque et si un mail partira. Repousser une case déjà débloquée, ou débloquer tout de suite une case fermée, demande une confirmation.

- **Petit mot** : texte simple de 1000 caractères au plus, retours à la ligne compris (aucun HTML). Il s'affiche à l'ouverture de la case, au-dessus des photos, et dans le mail de la case. Il reste secret jusqu'au déblocage : la base ne le livre pas avant. Une case peut n'avoir qu'un petit mot.
- **Mail de la case** : voir *Mails*. L'interrupteur *Prévenir par mail* (activé par défaut) le coupe pour une case ; *M'envoyer un aperçu* l'envoie à l'organisateur seul.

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

- Le mail du tirage passe par l'Edge Function `supabase/functions/notify-drawn`, avec le même compte Gmail. Ses secrets et sa commande de déploiement sont en tête du fichier. Le bouton *Envoyer à chacun son tirage par mail* apparaît quand la variable de dépôt `VITE_NOTIFY_DRAWN` vaut `on`.
  - Un mail par participant validé, qui ne contient que **son** destinataire : « Tu offres ton cadeau à : … », ses envies, le budget, la date et le lieu de l'échange, le mot de l'organisateur. Le nom n'est que dans le corps du mail, jamais dans le sujet ni l'aperçu (écran verrouillé).
  - Avant la date de *Révélation du tirage*, le mail n'annonce que cette date, sans nom, comme la page.
  - Renvoyable sans refaire le tirage : la fonction relit les paires en base à chaque envoi. Un retardataire validé mais pas encore ajouté au tirage ne reçoit rien (compté à part).
- Le mail « 🎁 Une nouvelle surprise t'attend » part tout seul au déblocage de chaque case, vers chaque participant validé : son prénom, la date et le titre de la case, le petit mot s'il y en a un, et le bouton *Découvrir ma surprise* (`cadeau.html?e=…&case=…`, qui met la case en avant). Pas de photo : la surprise reste sur le site.
  - Une tâche `pg_cron` (`notify-advent`, toutes les 5 minutes) appelle l'Edge Function `supabase/functions/notify-advent` par `pg_net`, seulement s'il y a une case à annoncer. Son URL et le secret partagé sont dans Vault, jamais dans le dépôt.
  - Une case vide n'est annoncée qu'une fois remplie ; après un dépôt de photos ou de vidéos, le mail attend 10 minutes que l'envoi soit fini.
  - Changer la date : le mail part à la nouvelle date, une seule fois. Une case repoussée dans le futur est réarmée (trigger `advent_items_relock`) : même déjà annoncée, elle redevient secrète et les participants recevront à nouveau un mail à sa nouvelle date (*Repousser sans mail* coupe ce mail). Une case annoncée déplacée à une autre date passée ne renvoie rien. Si la date change pendant un envoi, la file s'arrête pour cette case et tout le monde est prévenu à la nouvelle date.
  - Pas de doublon : chaque destinataire a un statut par case, un mail commencé n'est jamais renvoyé, une erreur SMTP est retentée jusqu'à 3 fois, et une exécution interrompue reprend à la suivante. Les mails partent un par un, 2 secondes d'écart.
  - Chacun peut s'en désinscrire dans *Profil* (case *Recevoir un mail à chaque nouvelle case*) ; le bas du mail le rappelle.
  - Installation, et pour changer de secret (effacer d'abord `NOTIFY_ADVENT_SECRET` de `.env.local`) :

    ```sh
    node scripts/notify-advent-setup.mjs   # secret de .env.local -> fonction + Vault
    npx supabase functions deploy notify-advent --use-api --no-verify-jwt --yes
    ```

  - Suivi : `select * from cron.job_run_details order by start_time desc limit 10;` et `select * from net._http_response order by created desc limit 10;`. Couper la tâche : `select cron.unschedule('notify-advent');`.

## Publier sur GitHub Pages

1. Dans *Settings › Secrets and variables › Actions › Variables*, crée `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` (clé publique), plus `VITE_NOTIFY_DRAWN=on` si la fonction de mail est déployée.
2. Dans *Settings › Pages*, choisis la source *GitHub Actions*.
3. Dans Supabase, *Authentication › URL Configuration* : *Site URL* = `https://<compte>.github.io/noelFV/`. Les redirections autorisées contiennent déjà `https://jeremeuhh.github.io/noelFV/**`.
4. Pousse sur `main`. Le workflow `.github/workflows/pages.yml` lance les tests, construit `dist/` et publie.

La page impose une CSP stricte : scripts et styles du site seulement, connexions et médias limités au projet Supabase.

## Ce qui est protégé, et ce qui ne l'est pas

- Personne ne voit le tirage des autres dans l'appli, pas même l'organisateur : la base ne renvoie à chacun que son propre destinataire, et le mail du tirage ne donne à chacun que le sien.
- Le tirage est uniforme parmi tous les tirages possibles. Il évite les échanges croisés (A offre à B et B offre à A) quand c'est possible.
- Le lien d'invitation permet seulement de demander à participer : l'organisateur valide chaque inscription. La base ne garde qu'une empreinte du code ; le lien en clair reste sur l'appareil de l'organisateur, qui peut en créer un nouveau à tout moment (l'ancien cesse alors de marcher).

Les limites qui restent :

- Le tirage est calculé dans le navigateur de l'organisateur. Un organisateur qui sait se servir des outils de développement peut lire les paires à ce moment-là. Pour s'en prémunir, confie le bouton *Lancer le tirage* à quelqu'un qui ne participe pas.
- Le propriétaire du projet Supabase peut lire toute la base depuis le tableau de bord.
- Le mail du tirage contient le nom du destinataire : le compte Gmail d'envoi en garde une copie dans *Messages envoyés*. Qui lit ce compte voit toutes les paires. Envoie depuis un compte que les participants ne lisent pas, ou vide ce dossier sans l'ouvrir.
- Un organisateur peut créer un lien de mot de passe pour n'importe quel participant (dépannage), donc entrer dans son compte. Le compte ne montre pourtant que le destinataire de ce participant.
- Une URL signée de photo ou de vidéo transférée à quelqu'un marche jusqu'à son expiration (6 heures).

## Les cas délicats

| Cas | Ce qui se passe |
|---|---|
| Retardataire | Le lien d'invitation marche encore après le tirage (sauf si les inscriptions sont fermées). L'organisateur le valide, puis *Ajouter au tirage* : un seul cadeau change de destinataire. |
| Refaire le tirage | *Relancer le tirage* demande confirmation et dit combien de personnes ont déjà découvert à qui elles offrent. Tout le monde reçoit un nouveau destinataire. |
| Quelqu'un se retire après le tirage | *Retirer*, puis relancer le tirage. |
| Mot de passe oublié | Lien *Mot de passe oublié* sur la page de connexion. |
| Couples, foyers | Même nom de foyer, ou exclusion « X n'offre pas à Y » dans un sens ou dans les deux. |
| Tirage impossible, ou moins de 3 personnes | Message clair, rien n'est tiré. |
| Révélation du tirage | Facultative : avant cette date, personne ne sait à qui il offre, ni sur le site ni dans le mail. Ce n'est pas le jour de l'échange (champ *Date*) : une révélation ce jour-là ou après est signalée dans *Organiser*, car personne n'aurait le temps d'acheter son cadeau. Le calendrier suit les dates de ses propres cases. |
| Mauvaise date pour une case | *Changer la date* en tête de la case. Déjà débloquée et repoussée : elle redevient secrète, le mail repart à la nouvelle date après confirmation. |
| Pas de mail pour une case | Couper *Prévenir par mail* sur la case avant son déblocage. Les cases déjà débloquées à la mise en service n'ont pas eu de mail. |
| Un participant ne veut plus de mails | Il décoche *Recevoir un mail à chaque nouvelle case* dans *Profil*. |

## Idées pour la suite

- Une messagerie anonyme entre celui qui offre et celui qui reçoit.
- Des rappels automatiques par mail une semaine avant.
- Un tirage vérifiable, où chacun peut contrôler que l'organisateur n'a pas triché.
- Un thème sombre.
