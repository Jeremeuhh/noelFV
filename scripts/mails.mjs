// Mails du site (gabarit : supabase/functions/_shared/mail.ts).
//   node scripts/mails.mjs build            réécrit supabase/templates/confirmation.html et recovery.html
//   node scripts/mails.mjs preview <dossier> rend chaque mail en PNG (600 et 375 px, clair et sombre),
//                                            variables remplacées par des valeurs d'exemple
// Les images de public/email/ sont servies en local pendant l'aperçu (Chromium headless).
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { authTemplates, renderDrawnMail, renderAdventMail, ASSETS, SITE } from '../supabase/functions/_shared/mail.ts';

const [cmd, outDir] = process.argv.slice(2);
const TEMPLATES = new URL('../supabase/templates/', import.meta.url);

if (cmd === 'build') {
  for (const [name, html] of Object.entries(authTemplates())) writeFileSync(new URL(`${name}.html`, TEMPLATES), html);
  console.log('Modèles Auth écrits dans supabase/templates/.');
} else if (cmd === 'preview' && outDir) {
  // Ce que ferait Supabase Auth avec les variables Go (exemple).
  const go = (html, page) => html
    .replace(/\{\{ if \.Data\.display_name \}\}(.*?)\{\{ end \}\}/g, (_, inner) => inner)
    .replaceAll('{{ .Data.display_name }}', 'Camille')
    .replaceAll('{{ .RedirectTo }}', `${SITE}${page}`)
    .replaceAll('{{ .TokenHash }}', 'pkce_3f9c2a7e5b1d4c08a6e2f71b9d0c5a34e8f6b2d1c7a9e0f3b5d8c2a1');
  const auth = authTemplates();
  const mails = {
    confirmation: go(readFileSync(new URL('confirmation.html', TEMPLATES), 'utf8'), 'confirmation.html'),
    'mot-de-passe': go(readFileSync(new URL('recovery.html', TEMPLATES), 'utf8'), 'mot-de-passe.html'),
    'tirage-fait': renderDrawnMail({ name: 'Camille', title: 'Noël 2026 chez Mamie', link: `${SITE}cadeau.html?e=6f1c2b8e-4a3d-4e9b-9c21-7d5e8f0a1b2c#tirage`,
      receiver: { name: 'Léo', wishes: 'Un roman policier, du chocolat noir\net des chaussettes de Noël bien moches.' },
      details: { budget: 25, date: '2026-12-24', place: 'Chez Mamie, Québec', message: 'Pulls moches obligatoires !' } }).html,
    'tirage-pas-encore-revele': renderDrawnMail({ name: 'Camille', title: 'Noël 2026 chez Mamie', link: `${SITE}cadeau.html?e=6f1c2b8e-4a3d-4e9b-9c21-7d5e8f0a1b2c#tirage`, revealAt: '2026-12-20T17:00:00Z' }).html,
    'calendrier-case': renderAdventMail({ name: 'Camille', title: 'Noël 2026 chez Mamie', caseTitle: 'Le sapin de Mamie', message: 'Ce matin, on a sorti les boules de Noël du grenier.\nRegarde qui a voulu poser l’étoile tout en haut !\n\nBonne journée, et à demain pour la suite.', unlockAt: '2026-12-06T07:00:00Z', link: `${SITE}cadeau.html?e=6f1c2b8e-4a3d-4e9b-9c21-7d5e8f0a1b2c&case=0b7d3c55-1e2f-4a8b-9c6d-5e4f3a2b1c0d` }).html,
    'calendrier-case-sans-mot': renderAdventMail({ name: 'Camille', title: 'Noël 2026 chez Mamie', unlockAt: '2026-12-07T07:00:00Z', link: `${SITE}cadeau.html?e=6f1c2b8e-4a3d-4e9b-9c21-7d5e8f0a1b2c&case=0b7d3c55-1e2f-4a8b-9c6d-5e4f3a2b1c0d` }).html,
  };
  if (auth.confirmation !== readFileSync(new URL('confirmation.html', TEMPLATES), 'utf8').replace(/\r\n/g, '\n')) console.warn('Attention : modèles Auth pas à jour, lance `node scripts/mails.mjs build`.');
  mkdirSync(outDir, { recursive: true });
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ headless: true });
  const publicDir = new URL('../public/email/', import.meta.url);
  for (const width of [600, 375]) {
    for (const scheme of ['light', 'dark']) {
      const page = await browser.newPage({ viewport: { width, height: 800 }, deviceScaleFactor: 1 });
      await page.route(`${ASSETS}**`, (route) => route.fulfill({ body: readFileSync(new URL(route.request().url().slice(ASSETS.length), publicDir)) }));
      await page.emulateMedia({ colorScheme: scheme });
      for (const [name, html] of Object.entries(mails)) {
        writeFileSync(join(outDir, `${name}.html`), html);
        await page.setContent(html, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: join(outDir, `${name}-${width}-${scheme === 'light' ? 'clair' : 'sombre'}.png`), fullPage: true });
      }
      await page.close();
    }
  }
  // Gmail ne charge pas les polices web : titres en Georgia.
  const gmail = await browser.newPage({ viewport: { width: 600, height: 800 } });
  await gmail.route(`${ASSETS}**`, (route) => route.request().url().endsWith('.woff2')
    ? route.abort()
    : route.fulfill({ body: readFileSync(new URL(route.request().url().slice(ASSETS.length), publicDir)) }));
  for (const [name, html] of Object.entries(mails)) {
    await gmail.setContent(html, { waitUntil: 'load' });
    await gmail.screenshot({ path: join(outDir, `${name}-600-sans-police-web.png`), fullPage: true });
  }
  await browser.close();
  console.log(`Aperçus écrits dans ${outDir}.`);
} else {
  console.error('Usage : node scripts/mails.mjs build | preview <dossier>');
  process.exit(1);
}
