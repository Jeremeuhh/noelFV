// Mails : modèles Auth à jour et liens token_hash intacts, échappement des mails des Edge Functions,
// images présentes et légères.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { authTemplates, renderDrawnMail, renderAdventMail, AUTH_LINKS, ASSETS } from '../supabase/functions/_shared/mail.ts';

// Fins de ligne normalisées : un checkout Windows (autocrlf) peut les passer en CRLF.
const read = (f) => readFileSync(new URL(`../supabase/templates/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const files = { confirmation: read('confirmation.html'), recovery: read('recovery.html') };
const count = (s, sub) => s.split(sub).length - 1;

test('les modèles Auth sont générés depuis le gabarit (node scripts/mails.mjs build)', () => {
  const fresh = authTemplates();
  assert.equal(files.confirmation, fresh.confirmation);
  assert.equal(files.recovery, fresh.recovery);
});

test('liens token_hash exacts, dans le bouton et en lien de secours', () => {
  assert.equal(AUTH_LINKS.confirmation, '{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=email');
  assert.equal(AUTH_LINKS.recovery, '{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery');
  for (const [name, html] of Object.entries(files)) {
    const link = AUTH_LINKS[name];
    assert.equal(count(html, `href="${link}"`), 2, name); // bouton + lien de secours
    assert.equal(count(html, `>${link}</a>`), 1, name);
    assert.doesNotMatch(html, /ConfirmationURL|\.SiteURL|\.Token\b/);
  }
});

test('seules des variables Go connues, et le prénom seulement sous condition', () => {
  const vars = Object.values(files).join('').match(/\{\{[^}]*\}\}/g);
  const allowed = new Set(['{{ .RedirectTo }}', '{{ .TokenHash }}', '{{ if .Data.display_name }}', '{{ .Data.display_name }}', '{{ end }}']);
  for (const v of vars) assert.ok(allowed.has(v), v);
  assert.match(files.confirmation, /Bienvenue\{\{ if \.Data\.display_name \}\}, \{\{ \.Data\.display_name \}\}\{\{ end \}\} !/);
});

test('mails compatibles : ni SVG ni script, préheader, mode sombre, images en absolu', () => {
  const drawn = renderDrawnMail({ name: 'A', title: 'B', link: 'https://x/cadeau.html?e=1', receiver: { name: 'D', wishes: 'E' } }).html;
  const later = renderDrawnMail({ name: 'A', title: 'B', link: 'https://x/cadeau.html?e=1', revealAt: '2026-12-24T17:00:00Z' }).html;
  for (const html of [...Object.values(files), drawn, later]) {
    assert.doesNotMatch(html, /<svg|<script/i);
    assert.match(html, /<meta name="color-scheme" content="light dark">/);
    assert.match(html, /display:none;font-size:1px/);
    for (const [, src] of html.matchAll(/<img src="([^"]+)"/g)) assert.ok(src.startsWith(ASSETS), src);
    for (const tag of html.match(/<img [^>]+>/g)) assert.match(tag, /width="\d+" height="\d+" alt="/);
  }
});

test('images de public/email/ présentes, moins de 150 Ko au total', () => {
  const srcs = new Set([...Object.values(files), renderAdventMail({ name: '', title: 'T', unlockAt: '2026-12-01T06:00:00Z', link: 'https://x' }).html]
    .flatMap((h) => [...h.matchAll(/<img src="([^"]+)"/g)].map((m) => m[1].slice(ASSETS.length))));
  let total = 0;
  for (const f of srcs) total += statSync(new URL(`../public/email/${f}`, import.meta.url)).size;
  assert.ok(srcs.size >= 4);
  assert.ok(total < 150 * 1024, `${total} octets`);
  statSync(new URL('../public/email/berkshire-swash.woff2', import.meta.url));
});

test('tirage : dit à qui on offre, dans le corps seulement ; texte saisi échappé, lien exact', () => {
  const link = 'https://jeremeuhh.github.io/noelFV/cadeau.html?e=6f1c2b8e-4a3d-4e9b-9c21-7d5e8f0a1b2c#tirage';
  const m = renderDrawnMail({
    name: '<b>Zoé</b>', title: 'Noël "chez" <Mamie>', link,
    receiver: { name: 'Léo <i>', wishes: 'Un livre\r\n& des <chaussettes>' },
    details: { budget: 25, date: '2027-01-09', place: 'Chez Mamie', message: 'Pulls moches\nobligatoires.' },
  });
  // Sujet et préheader s'affichent sur l'écran verrouillé : jamais le nom du destinataire.
  assert.equal(m.subject, 'Noël "chez" <Mamie> : à qui tu offres ton cadeau');
  assert.match(m.html, /display:none;font-size:1px[^>]*>Le résultat du tirage, rien que pour toi\. Garde le secret !/);
  assert.doesNotMatch(m.html, /<title>[^<]*Léo/);
  // Le nom, en clair dans le corps, sous « Tu offres ton cadeau à ».
  assert.match(m.html, /Tu offres ton cadeau à<\/p>\s*<p class="h1 serif"[^>]*>Léo &#60;i&#62;<\/p>/);
  assert.match(m.html, /Ses envies<\/p>\s*<p class="ink"[^>]*>Un livre<br>&#38; des &#60;chaussettes&#62;<\/p>/);
  assert.match(m.html, />Budget<\/td><td[^>]*>25\s€<\/td>/);
  assert.match(m.html, />Quand<\/td><td[^>]*>samedi 9 janvier 2027<\/td>/);
  assert.match(m.html, />Où<\/td><td[^>]*>Chez Mamie<\/td>/);
  assert.match(m.html, /Le mot de l’organisateur<\/p>\s*<p class="ink"[^>]*>Pulls moches<br>obligatoires\.<\/p>/);
  assert.match(m.html, />Voir à qui j’offre<\/a>/);
  assert.match(m.html, /\.letter\{background:#1d3d33/);
  assert.doesNotMatch(m.html, /<b>Zoé|<Mamie>|<i>|<chaussettes>/);
  assert.match(m.html, /Bonjour &#60;b&#62;Zoé&#60;\/b&#62;,/);
  assert.equal(count(m.html, `href="${link}"`), 2);
  // Plus rien ne laisse croire qu'on reçoit un cadeau.
  for (const s of [m.html, m.text, m.subject]) assert.doesNotMatch(s, /Ouvrir mon cadeau|ton cadeau t’attend|ouvrir ton cadeau/i);
  assert.match(m.text, /^Bonjour <b>Zoé<\/b>,\n/);
  assert.match(m.text, /\nTu offres ton cadeau à : Léo <i>\n/);
  assert.match(m.text, /\nSes envies :\nUn livre\n& des <chaussettes>\n\nBudget : 25\s€\nQuand : samedi 9 janvier 2027\nOù : Chez Mamie\n/);
  assert.match(m.text, /\nLe mot de l’organisateur :\nPulls moches\nobligatoires\.\n/);
  assert.ok(m.text.includes(`Voir à qui j’offre : ${link}`));
  assert.doesNotMatch(m.text, /<a |<p|&nbsp;/);
});

test('tirage sans envie ni détail : message d’attente, pas de tableau vide', () => {
  const m = renderDrawnMail({ name: ' ', title: 'T', link: 'https://x', receiver: { name: 'Léo', wishes: '  ' } });
  assert.match(m.html, /Pas encore d’envie notée\./);
  assert.doesNotMatch(m.html, />Budget<|>Quand<|>Où<|Le mot de l’organisateur/);
  assert.match(m.text, /^Bonjour,\n/);
  assert.match(m.text, /Tu offres ton cadeau à : Léo\n\nSes envies : pas encore d’envie notée\./);
  assert.doesNotMatch(m.text, /Budget|Le mot de/);
});

test('tirage pas encore révélé : la date (heure de Paris), aucun nom', () => {
  const link = 'https://x/cadeau.html?e=1#tirage';
  const m = renderDrawnMail({ name: 'Zoé', title: 'Noël', link, revealAt: '2026-12-24T17:00:00Z' });
  assert.equal(m.subject, 'Noël : le tirage est fait');
  assert.match(m.html, /Tu découvriras à qui tu offres ton cadeau <strong>le jeudi 24 décembre 2026 à 18:00<\/strong>/);
  assert.doesNotMatch(m.html, /Tu offres ton cadeau à|Ses envies/);
  assert.match(m.html, />Voir mon tirage<\/a>/);
  assert.equal(count(m.html, `href="${link}"`), 2);
  assert.match(m.text, /Tu découvriras à qui tu offres ton cadeau le jeudi 24 décembre 2026 à 18:00, sur ta page\./);
  assert.ok(m.text.includes(`Voir mon tirage : ${link}`));
});

test('nouvelle surprise : date à l’heure de Paris, titre et mot de la case échappés, désinscription', () => {
  // 23 h 30 UTC le 5 = 0 h 30 le 6 à Paris.
  const link = 'https://x/cadeau.html?e=1&case=2';
  const m = renderAdventMail({ name: 'Léo', title: 'Noël', caseTitle: '<i>une chanson</i>', message: 'Ligne <b>1</b>\r\nLigne 2 & fin', unlockAt: '2026-12-05T23:30:00Z', link });
  assert.equal(m.subject, '🎁 Une nouvelle surprise t’attend (6 décembre)');
  assert.match(m.html, />6<\/div>/);
  assert.match(m.html, /La case du <strong>6 décembre<\/strong>/);
  assert.match(m.html, /&#60;i&#62;une chanson/);
  assert.match(m.html, /Ligne &#60;b&#62;1&#60;\/b&#62;<br>Ligne 2 &#38; fin/);
  assert.doesNotMatch(m.html, /<b>1|<i>une/);
  assert.match(m.html, />Découvrir ma surprise<\/a>/);
  assert.equal(count(m.html, `href="${link.replace('&', '&#38;')}"`), 2);
  assert.match(m.html, /Recevoir un mail à chaque nouvelle case.*href="https:\/\/jeremeuhh\.github\.io\/noelFV\/profil\.html"/s);
  assert.match(m.html, /\.letter\{background:#1d3d33/); // mot de la case lisible en mode sombre
  assert.doesNotMatch(m.html, /Aperçu|<img [^>]*videos/);
  assert.match(m.text, /une chanson/);
  assert.match(m.text, /Un petit mot glissé dans la case :\n\nLigne <b>1<\/b>\nLigne 2 & fin\n/);
  assert.ok(m.text.includes(link) && m.text.includes('profil.html'));
  assert.doesNotMatch(m.text, /&nbsp;|<a |<p/);
});

test('nouvelle surprise sans titre ni mot : court, donne envie ; aperçu signalé', () => {
  const m = renderAdventMail({ name: '', title: 'Noël', unlockAt: '2026-12-01T06:00:00Z', link: 'https://x' });
  assert.doesNotMatch(m.html, /Derrière la porte|class="letter"/);
  assert.match(m.html, /La case du <strong>1er décembre<\/strong>.*Une surprise t’attend derrière la porte\.<\/p>/);
  assert.match(m.html, /Viens vite voir ce qu’elle cache&nbsp;!/);
  assert.match(m.text, /^Bonjour,\n/);
  const p = renderAdventMail({ name: 'Léo', title: 'Noël', message: ' ', unlockAt: '2026-12-01T06:00:00Z', link: 'https://x', preview: true });
  assert.equal(p.subject, '[Aperçu] 🎁 Une nouvelle surprise t’attend (1er décembre)');
  assert.match(p.html, /ce mail n’est parti que vers toi/);
  assert.doesNotMatch(p.html, /class="letter"/); // un mot vide ne fait pas de carte
  assert.match(p.text, /^Aperçu : /);
});
