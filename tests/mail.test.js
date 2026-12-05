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
  const drawn = renderDrawnMail({ name: 'A', title: 'B', when: 'C', link: 'https://x/cadeau.html?e=1' }).html;
  for (const html of [...Object.values(files), drawn]) {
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

test('« c’est tiré » : texte saisi échappé, lien exact, version texte', () => {
  const link = 'https://jeremeuhh.github.io/noelFV/cadeau.html?e=6f1c2b8e-4a3d-4e9b-9c21-7d5e8f0a1b2c';
  const m = renderDrawnMail({ name: '<b>Zoé</b>', title: 'Noël "chez" <Mamie>', when: 'Tu peux l’ouvrir dès maintenant.', link });
  assert.equal(m.subject, 'C’est tiré : Noël "chez" <Mamie>');
  assert.doesNotMatch(m.html, /<b>Zoé|<Mamie>/);
  assert.match(m.html, /Bonjour &#60;b&#62;Zoé&#60;\/b&#62;,/);
  assert.equal(count(m.html, `href="${link}"`), 2);
  assert.match(m.text, /^Bonjour <b>Zoé<\/b>,\n/);
  assert.ok(m.text.includes(link) && m.text.includes('Tu peux l’ouvrir dès maintenant.'));
  assert.doesNotMatch(m.text, /<a |<p|&nbsp;/);
  assert.match(renderDrawnMail({ name: ' ', title: 'T', when: '', link }).text, /^Bonjour,\n/);
});

test('case du calendrier : date à l’heure de Paris, titre de case facultatif', () => {
  // 23 h 30 UTC le 5 = 0 h 30 le 6 à Paris.
  const m = renderAdventMail({ name: 'Léo', title: 'Noël', caseTitle: '<i>une chanson</i>', unlockAt: '2026-12-05T23:30:00Z', link: 'https://x/cadeau.html?e=1' });
  assert.equal(m.subject, 'La case du 6 décembre est ouverte : Noël');
  assert.match(m.html, />6<\/div>/);
  assert.match(m.html, /dimanche 6 décembre 2026 à 00:30/);
  assert.match(m.html, /&#60;i&#62;une chanson/);
  assert.match(m.text, /une chanson/);
  assert.doesNotMatch(renderAdventMail({ name: 'Léo', title: 'Noël', unlockAt: '2026-12-01T06:00:00Z', link: 'https://x' }).html, /Derrière la porte/);
});
