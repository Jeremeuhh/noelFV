// Mails aux couleurs du site : une carte de vœux (ciel de nuit, guirlande et traîneau en bandeau,
// papier crème, bande tricotée en pied). Un seul gabarit sert à tout :
//   - renderDrawnMail / renderAdventMail : appelés par les Edge Functions (Deno) ;
//   - les modèles Auth (supabase/templates/*.html) : générés par `node scripts/mails.mjs build`,
//     avec les variables Go laissées telles quelles.
// TypeScript sans dépendance, effaçable par Node (scripts/mails.mjs, tests/mail.test.js).
//
// Règles de mail : tables, 600 px, CSS en ligne ; le <style> d'en-tête n'apporte que du confort
// (mobile, mode sombre, police des titres). Pas de SVG ni de JS (Gmail ne les affiche pas) : les
// illustrations sont des PNG @2x de public/email/ (`node scripts/mail-images.mjs`), servies en
// absolu par GitHub Pages. Aucun texte utile dans une image.

export const SITE = 'https://jeremeuhh.github.io/noelFV/';
export const ASSETS = `${SITE}email/`;

export const escape = (s: string) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const C = {
  bg: '#f1e7d6', paper: '#fffdf8', ink: '#1d2a24', muted: '#55625b', green: '#1f4d3a', night: '#143528',
  red: '#a3262a', redDark: '#7d1c20', gold: '#c99a2e', goldLight: '#e9c46a', line: '#e4dccd', cream: '#f6e3a6',
};
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
// Outlook (Word) ignore la pile de repli si la police web est inconnue : la classe .serif le
// ramène à Georgia (voir le bloc [if mso]).
const SERIF = "'Noel Titres',Georgia,'Times New Roman',serif";

export type Img = { file: string; width: number; height: number; alt: string };
export type MailParts = {
  title: string;          // <title>, texte brut
  preheader: string;      // aperçu dans la liste des mails, texte brut
  heading: string;        // HTML sûr
  art?: string;           // HTML sûr, au-dessus du titre (vignette, case du calendrier)
  paragraphs: string[];   // HTML sûr
  aside?: string;         // HTML sûr, entre les paragraphes et le bouton (le mot d'une case)
  button: { label: string; href: string }; // href déjà prêt pour un attribut (échappé ou variable Go)
  linkText?: string;      // lien de secours affiché ; href par défaut
  note?: string;          // petite ligne sous le bouton, HTML sûr
  footnote?: string;      // sous un filet doré, HTML sûr
  footer?: string;        // sous la carte, HTML sûr
  css?: string;           // règles en plus dans le <style> d'en-tête (mode sombre d'un bloc)
};

export const img = ({ file, width, height, alt }: Img, extra = '') =>
  `<img src="${ASSETS}${file}" width="${width}" height="${height}" alt="${escape(alt)}" border="0" style="display:block;border:0;outline:none;text-decoration:none;height:auto;max-width:100%;font-family:${SANS};font-size:13px;color:${C.muted};${extra}">`;

export const SPOTS = {
  santa: { file: 'spot-pere-noel.png', width: 170, height: 140, alt: 'Le Père Noël, un paquet à ses pieds' },
  reindeer: { file: 'spot-renne.png', width: 170, height: 140, alt: 'Un renne avec son écharpe rouge' },
  gifts: { file: 'spot-paquets.png', width: 230, height: 120, alt: 'Trois paquets-cadeaux' },
  holly: { file: 'houx.png', width: 72, height: 52, alt: '' },
} satisfies Record<string, Img>;

const spot = (s: Img) =>
  `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;"><tr><td align="center" style="padding:0 0 10px;">${img(s)}</td></tr></table>`;

// Préheader, puis des espaces insécables invisibles pour que l'aperçu ne pioche pas dans le corps.
const preheader = (t: string) =>
  `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escape(t)}${'&#847;&zwnj;&nbsp;'.repeat(60)}</div>`;

const p = (html: string, size = 17, color = C.ink, cls = 'ink') =>
  `<p class="${cls}" style="margin:0 0 14px;font-family:${SANS};font-size:${size}px;line-height:${Math.round(size * 1.55)}px;color:${color};">${html}</p>`;

// Bouton « bulletproof » : la cellule porte la couleur (Outlook : mso-padding-alt), le lien couvre
// toute la surface ailleurs.
const button = ({ label, href }: { label: string; href: string }) => `
<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:6px auto 0;">
  <tr>
    <td class="btn" align="center" bgcolor="${C.red}" style="background:${C.red};border-radius:12px;border-bottom:3px solid ${C.redDark};mso-padding-alt:15px 34px;">
      <a href="${href}" target="_blank" style="display:inline-block;padding:15px 34px;font-family:${SANS};font-size:18px;line-height:22px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">${label}</a>
    </td>
  </tr>
</table>`;

// Supabase Auth passe les modèles par html/template, qui supprime les commentaires HTML : les blocs
// [if mso] n'y servent que de bonus. Le @font-face est donc dans @media screen, qu'Outlook (Word)
// ignore ; sans cela il afficherait les titres en Times New Roman.
const style = (extra = '') => `
<!--[if mso]>
<noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript>
<style>.serif{font-family:Georgia,serif !important;}</style>
<![endif]-->
<style>
@media screen{@font-face{font-family:'Noel Titres';src:url('${ASSETS}berkshire-swash.woff2') format('woff2');font-weight:400;font-style:normal;}}
:root{color-scheme:light dark;supported-color-schemes:light dark;}
body{margin:0 !important;padding:0 !important;width:100% !important;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}
a[x-apple-data-detectors]{color:inherit !important;text-decoration:none !important;}
@media screen and (max-width:620px){
  .wrap{width:100% !important;}
}
@media screen and (max-width:480px){
  .px{padding-left:22px !important;padding-right:22px !important;}
  .h1{font-size:31px !important;line-height:36px !important;}
  .btn a{display:block !important;padding-left:18px !important;padding-right:18px !important;}
}
@media (prefers-color-scheme:dark){
  .bg{background:#0c1d15 !important;}
  .paper{background:#15322a !important;}
  .ink{color:#f4ecdc !important;}
  .soft{color:#c9c2b0 !important;}
  .h1{color:${C.goldLight} !important;}
  .lk{color:${C.goldLight} !important;}
  .rule{border-color:#36584a !important;}
}
[data-ogsb] .bg{background:#0c1d15 !important;}
[data-ogsb] .paper{background:#15322a !important;}
[data-ogsc] .ink{color:#f4ecdc !important;}
[data-ogsc] .soft{color:#c9c2b0 !important;}
[data-ogsc] .h1,[data-ogsc] .lk{color:${C.goldLight} !important;}
${extra}</style>`;

export function layout(m: MailParts): string {
  const linkText = m.linkText ?? m.button.href;
  return `<!doctype html>
<html lang="fr" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escape(m.title)}</title>${style(m.css ? `${m.css}\n` : '')}
</head>
<body class="bg" style="margin:0;padding:0;background:${C.bg};">
${preheader(m.preheader)}
<table role="presentation" class="bg" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.bg}" style="background:${C.bg};">
  <tr>
    <td align="center" style="padding:24px 10px 28px;">
      <!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
      <table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;border-radius:18px;overflow:hidden;border:1px solid ${C.line};">
        <tr>
          <td class="serif" align="center" bgcolor="${C.night}" style="background:${C.night};padding:20px 24px 2px;font-family:${SERIF};font-size:26px;line-height:32px;color:${C.goldLight};">Noël canadien</td>
        </tr>
        <tr>
          <td bgcolor="${C.night}" style="background:${C.night};font-size:0;line-height:0;">${img({ file: 'bandeau.png', width: 600, height: 150, alt: 'Le traîneau du Père Noël passe devant la lune' }, 'width:100%;')}</td>
        </tr>
        <tr>
          <td class="paper px" bgcolor="${C.paper}" align="center" style="background:${C.paper};padding:12px 44px 30px;text-align:center;">
            ${m.art ?? ''}
            <h1 class="h1 serif" style="margin:0 0 16px;font-family:${SERIF};font-weight:400;font-size:36px;line-height:42px;color:${C.green};">${m.heading}</h1>
            ${m.paragraphs.map((x) => p(x)).join('\n            ')}${m.aside ? `\n            ${m.aside}` : ''}
            ${button(m.button)}
            ${m.note ? `<p class="soft" style="margin:14px 0 0;font-family:${SANS};font-size:14px;line-height:21px;color:${C.muted};">${m.note}</p>` : ''}
            <p class="soft" style="margin:18px 0 0;font-family:${SANS};font-size:13px;line-height:20px;color:${C.muted};">Si le bouton ne répond pas, copie ce lien dans ton navigateur :</p>
            <p style="margin:4px 0 0;font-family:${SANS};font-size:13px;line-height:20px;word-break:break-all;"><a class="lk" href="${m.button.href}" target="_blank" style="color:${C.green};text-decoration:underline;">${linkText}</a></p>
            ${m.footnote ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0;"><tr><td class="rule soft" style="border-top:1px solid ${C.line};padding:16px 0 0;font-family:${SANS};font-size:14px;line-height:21px;color:${C.muted};text-align:center;">${m.footnote}</td></tr></table>` : ''}
          </td>
        </tr>
        <tr>
          <td bgcolor="${C.red}" style="background:${C.red};font-size:0;line-height:0;">${img({ file: 'tricot.png', width: 600, height: 24, alt: '' }, 'width:100%;')}</td>
        </tr>
      </table>
      <table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;">
        <tr>
          <td class="soft" align="center" style="padding:18px 24px 0;font-family:${SANS};font-size:13px;line-height:20px;color:${C.muted};">${m.footer ?? `Le Noël canadien, un échange de cadeaux entre proches.<br><a class="lk" href="${SITE}" target="_blank" style="color:${C.green};">jeremeuhh.github.io/noelFV</a>`}</td>
        </tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td>
  </tr>
</table>
</body>
</html>
`;
}

// ---------- Modèles Auth (variables Go laissées telles quelles, voir scripts/mails.mjs) ----------

// Liens au format token_hash : la page vérifie le jeton elle-même (voir supabase/config.jsonc).
export const AUTH_LINKS = {
  confirmation: '{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email',
  recovery: '{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery',
};

export const authTemplates = (): Record<'confirmation' | 'recovery', string> => ({
  confirmation: layout({
    title: 'Confirme ton adresse',
    preheader: 'Un clic pour confirmer ton adresse et rejoindre le Noël canadien.',
    art: spot(SPOTS.santa),
    heading: 'Bienvenue{{ if .Data.display_name }}, {{ .Data.display_name }}{{ end }} !',
    paragraphs: ['Merci pour ton inscription au Noël canadien. Confirme ton adresse d’un clic&nbsp;; l’organisateur validera ensuite ta participation.'],
    button: { label: 'Confirmer mon adresse', href: AUTH_LINKS.confirmation },
    note: 'Le lien marche pendant 24&nbsp;heures.',
    footnote: 'Tu n’as rien demandé&nbsp;? Ignore ce mail&nbsp;: sans clic, aucun compte n’est activé.',
  }),
  recovery: layout({
    title: 'Nouveau mot de passe',
    preheader: 'Choisis un nouveau mot de passe pour le Noël canadien.',
    art: spot(SPOTS.reindeer),
    heading: 'Un nouveau mot de passe&nbsp;?',
    paragraphs: ['Pas de souci, ça arrive à tout le monde. Le bouton t’amène sur le site pour en choisir un nouveau.'],
    button: { label: 'Choisir mon mot de passe', href: AUTH_LINKS.recovery },
    note: 'Le lien ne sert qu’une fois.',
    footnote: 'Tu n’as rien demandé&nbsp;? Ignore ce mail&nbsp;: ton mot de passe actuel reste valable.',
  }),
});

// ---------- Mails des Edge Functions ----------

export type Mail = { subject: string; html: string; text: string };
const hello = (name: string) => (name.trim() ? `Bonjour ${name.trim()},` : 'Bonjour,');
// Texte saisi : fins de ligne normalisées, blancs autour retirés.
const plain = (s?: string | null) => (s ?? '').replace(/\r\n?/g, '\n').trim();

// Une carte glissée dans l'enveloppe : papier crème, liseré doré, petite étiquette en capitales.
// label et body : HTML sûr. Classe .letter : mode sombre (LETTER_CSS).
const LETTER = '#fbf3df';
const LETTER_CSS = `@media (prefers-color-scheme:dark){.letter{background:#1d3d33 !important;border-top-color:#36584a !important;border-right-color:#36584a !important;border-bottom-color:#36584a !important;}}
[data-ogsb] .letter{background:#1d3d33 !important;border-top-color:#36584a !important;border-right-color:#36584a !important;border-bottom-color:#36584a !important;}`;
const letterBox = (label: string, body: string, align = 'left') => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 22px;">
              <tr><td class="letter" bgcolor="${LETTER}" style="background:${LETTER};border:1px solid #ecdcb4;border-left:4px solid ${C.gold};border-radius:12px;padding:16px 22px 18px;text-align:${align};">
                <p class="soft" style="margin:0 0 8px;font-family:${SANS};font-size:12px;line-height:16px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:${C.muted};">${label}</p>
                ${body}
              </td></tr>
            </table>`;
// Texte libre en italique, comme écrit à la main (échappé, retours à la ligne gardés).
const handwritten = (words: string) =>
  `<p class="ink" style="margin:0;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:18px;line-height:28px;color:${C.ink};">${escape(words).replace(/\n/g, '<br>')}</p>`;

// Formats du mail du tirage, en français. Le budget suit fmtMoney (src/lib/dom.js).
const money = (n?: number | string | null) => {
  const v = n == null || n === '' ? NaN : Number(n);
  return Number.isFinite(v)
    ? v.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: Number.isInteger(v) ? 0 : 2 })
    : '';
};
// « 2027-01-09 » -> « samedi 9 janvier 2027 » (jour civil : aucun fuseau ne doit le décaler).
const fullDay = (d?: string | null) =>
  d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { dateStyle: 'full', timeZone: 'UTC' }) : '';
// Instant ISO -> « samedi 9 janvier 2027 à 12:00 », heure de Paris.
const parisDateTime = (iso: string) =>
  new Date(iso).toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Europe/Paris' });

export type DrawnDetails = { budget?: number | string | null; date?: string | null; place?: string | null; message?: string | null };

// Mail du tirage (notify-drawn) : dit à chacun à qui IL offre son cadeau. Un mail par personne,
// qui ne contient que son propre destinataire. Le nom n'est que dans le corps, jamais dans le sujet
// ni le préheader : ils s'affichent sur l'écran verrouillé et dans la liste des mails.
//   receiver : la personne à qui offrir, et ses envies. null tant que le tirage n'est pas révélé
//              (revealAt dans le futur) : le mail annonce alors la date, sans nom.
//   details  : budget, date et lieu de l'échange, mot de l'organisateur (tous facultatifs).
export function renderDrawnMail({ name, title, link, receiver = null, revealAt = null, details = {} }: {
  name: string; title: string; link: string;
  receiver?: { name: string; wishes?: string | null } | null;
  revealAt?: string | null;
  details?: DrawnDetails;
}): Mail {
  const footnote = 'Chut&nbsp;! Ce mail n’est que pour toi&nbsp;: garde le secret jusqu’au jour de l’échange.';
  const sign = `-- \nLe Noël canadien\n${SITE}`;

  if (!receiver) {
    const when = revealAt ? `le ${parisDateTime(revealAt)}` : 'très bientôt';
    const subject = `${title} : le tirage est fait`;
    const html = layout({
      title: subject,
      preheader: `Tu découvriras à qui tu offres ton cadeau ${when}.`,
      art: spot(SPOTS.gifts),
      heading: 'Le tirage est fait&nbsp;!',
      paragraphs: [escape(hello(name)), `Le tirage de «&nbsp;${escape(title)}&nbsp;» est fait. Tu découvriras à qui tu offres ton cadeau <strong>${escape(when)}</strong>, sur ta page.`],
      button: { label: 'Voir mon tirage', href: escape(link) },
      footnote,
    });
    const text = `${hello(name)}\n\nLe tirage de « ${title} » est fait. Tu découvriras à qui tu offres ton cadeau ${when}, sur ta page.\n\nVoir mon tirage : ${link}\n\n${footnote.replaceAll('&nbsp;', ' ')}\n\n${sign}`;
    return { subject, html, text };
  }

  const who = receiver.name.trim() || 'un participant';
  const wishes = plain(receiver.wishes);
  const words = plain(details.message);
  const facts = ([['Budget', money(details.budget)], ['Quand', fullDay(details.date)], ['Où', plain(details.place)]] as const)
    .filter(([, v]) => v);
  const recipient = letterBox('Tu offres ton cadeau à',
    `<p class="h1 serif" style="margin:0;font-family:${SERIF};font-weight:400;font-size:36px;line-height:42px;color:${C.red};">${escape(who)}</p>`, 'center');
  const wishesBox = letterBox('Ses envies', wishes ? handwritten(wishes)
    : `<p class="soft" style="margin:0;font-family:${SANS};font-size:16px;line-height:24px;color:${C.muted};">Pas encore d’envie notée. Ta page les affichera dès qu’il y en aura.</p>`);
  const factsTable = facts.length ? `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 22px;">
              ${facts.map(([k, v]) => `<tr><td class="soft" style="padding:3px 12px 3px 0;font-family:${SANS};font-size:15px;line-height:22px;color:${C.muted};text-align:right;">${k}</td><td class="ink" style="padding:3px 0;font-family:${SANS};font-size:16px;line-height:22px;font-weight:700;color:${C.ink};text-align:left;">${escape(v)}</td></tr>`).join('\n              ')}
            </table>` : '';
  const subject = `${title} : à qui tu offres ton cadeau`;
  const html = layout({
    title: subject,
    preheader: 'Le résultat du tirage, rien que pour toi. Garde le secret !',
    art: spot(SPOTS.gifts),
    heading: 'Le tirage est fait&nbsp;!',
    paragraphs: [escape(hello(name)), `Voici ton tirage pour «&nbsp;${escape(title)}&nbsp;». C’est toi qui choisis et offres un cadeau à cette personne&nbsp;:`],
    aside: [recipient, wishesBox, factsTable, words ? letterBox('Le mot de l’organisateur', handwritten(words)) : ''].filter(Boolean).join('\n            '),
    button: { label: 'Voir à qui j’offre', href: escape(link) },
    note: 'Sur ta page, ses envies sont toujours à jour.',
    footnote,
    css: LETTER_CSS,
  });
  const text = [
    `${hello(name)}\n\n`,
    `Voici ton tirage pour « ${title} ». C’est toi qui choisis et offres un cadeau à cette personne.\n\n`,
    `Tu offres ton cadeau à : ${who}\n\n`,
    wishes ? `Ses envies :\n${wishes}\n\n` : 'Ses envies : pas encore d’envie notée. Ta page les affichera dès qu’il y en aura.\n\n',
    facts.length ? `${facts.map(([k, v]) => `${k} : ${v}`).join('\n')}\n\n` : '',
    words ? `Le mot de l’organisateur :\n${words}\n\n` : '',
    `Voir à qui j’offre : ${link}\n\n`,
    `${footnote.replaceAll('&nbsp;', ' ')}\n\n`,
    sign,
  ].join('');
  return { subject, html, text };
}

// « Une nouvelle surprise t'attend » (Edge Function notify-advent) : une case du calendrier vient de
// se débloquer. unlockAt : date ISO, affichée à l'heure de Paris. caseTitle et message : facultatifs,
// saisis par l'organisateur (texte brut : échappé, retours à la ligne gardés). Pas de photo : la
// surprise reste sur le site. preview : aperçu envoyé à l'organisateur seul.
export const PROFILE_URL = `${SITE}profil.html`;

export function renderAdventMail({ name, title, caseTitle, message, unlockAt, link, preview = false }: {
  name: string; title: string; caseTitle?: string | null; message?: string | null; unlockAt: string; link: string; preview?: boolean;
}): Mail {
  const at = new Date(unlockAt);
  const paris = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', ...o }).format(at);
  const day = paris({ day: 'numeric' }), month = paris({ month: 'long' });
  const when = `${day === '1' ? '1er' : day} ${month}`; // « 1er décembre »
  const what = caseTitle?.trim() ?? '';
  const words = plain(message);
  // La case du jour, en HTML (le chiffre reste du texte) : porte rouge, cadre doré, houx au-dessus.
  const door = `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 18px;">
  <tr><td align="center" style="padding:0 0 2px;">${img(SPOTS.holly, 'margin:0 auto;')}</td></tr>
  <tr><td align="center" bgcolor="${C.red}" width="124" style="width:124px;background:${C.red};border:3px solid ${C.gold};border-radius:14px;padding:12px 0 14px;">
    <div class="serif" style="font-family:${SERIF};font-size:64px;line-height:66px;color:#fffdf8;">${escape(day)}</div>
    <div style="font-family:${SANS};font-size:15px;line-height:20px;color:${C.cream};">${escape(month)}</div>
  </td></tr>
</table>`;
  // Le mot de la case, comme une carte glissée dans l'enveloppe.
  const letter = words && letterBox('Un petit mot glissé dans la case', handwritten(words));
  const intro = `La case du <strong>${escape(when)}</strong> du calendrier «&nbsp;${escape(title)}&nbsp;» vient de se débloquer.`
    + (what ? ` Derrière la porte&nbsp;: <strong>«&nbsp;${escape(what)}&nbsp;»</strong>.` : ' Une surprise t’attend derrière la porte.');
  const optOut = 'Tu reçois ce mail à chaque nouvelle case du calendrier. Pour ne plus le recevoir, décoche «&nbsp;Recevoir un mail à chaque nouvelle case&nbsp;» dans';
  const html = layout({
    title: 'Une nouvelle surprise t’attend',
    preheader: `La case du ${when} du calendrier « ${title} » vient de se débloquer.`,
    art: door,
    heading: 'Une nouvelle surprise t’attend',
    paragraphs: [escape(hello(name)), intro, ...(words ? [] : ['Viens vite voir ce qu’elle cache&nbsp;!'])],
    aside: letter || undefined,
    button: { label: 'Découvrir ma surprise', href: escape(link) },
    note: preview ? '<strong>Aperçu</strong>&nbsp;: ce mail n’est parti que vers toi.' : undefined,
    footnote: `${optOut} <a class="lk" href="${PROFILE_URL}" target="_blank" style="color:${C.green};">ton profil</a>.`,
    css: LETTER_CSS,
  });
  const text = [
    preview ? 'Aperçu : ce mail n’est parti que vers toi.\n\n' : '',
    `${hello(name)}\n\n`,
    `La case du ${when} du calendrier « ${title} » vient de se débloquer.`,
    what ? ` Derrière la porte : « ${what} ».\n\n` : ' Une surprise t’attend derrière la porte.\n\n',
    words ? `Un petit mot glissé dans la case :\n\n${words}\n\n` : 'Viens vite voir ce qu’elle cache !\n\n',
    `Découvrir ma surprise : ${link}\n\n`,
    `${optOut.replaceAll('&nbsp;', ' ')} ton profil : ${PROFILE_URL}\n\n`,
    `-- \nLe Noël canadien\n${SITE}`,
  ].join('');
  return { subject: `${preview ? '[Aperçu] ' : ''}🎁 Une nouvelle surprise t’attend (${when})`, html, text };
}
