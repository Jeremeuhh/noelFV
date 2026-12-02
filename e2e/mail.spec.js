import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { mailHtml } from '../src/mail.js';

// Participants fictifs. Les identifiants vidéo sont inventés.
const PEOPLE = [
  { name: 'Alice', foyer: 'couple', email: 'alice@example.test', video: 'https://youtu.be/AbCdEfGhIjK', wish: 'Un polar' },
  { name: 'Bruno', foyer: 'couple', email: 'bruno@example.test', video: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz01234/view', wish: '' },
  { name: 'Chloé', foyer: '', email: 'chloe@example.test', video: 'https://www.youtube.com/watch?v=ZyXwVuTsRqP', wish: 'Du thé fumé' },
  { name: 'David', foyer: '', email: 'david@example.test', video: '', wish: 'Des chaussettes' },
];
const byName = Object.fromEntries(PEOPLE.map((p) => [p.name, p]));

test('mode mail : tirage, export, et chaque lien ne révèle que sa propre attribution', async ({ browser }, info) => {
  const viewport = info.project.use.viewport;
  const shot = (page, name, animations = 'disabled') => page.screenshot({ path: `captures/${info.project.name}-mail-${name}.png`, fullPage: true, animations });
  const ctx = await browser.newContext({ viewport, permissions: ['clipboard-read', 'clipboard-write'] });
  const org = await ctx.newPage();

  await org.goto('./');
  await org.getByRole('button', { name: 'Créer un Noël canadien' }).click();
  await expect(org.getByText('Envoi par mail', { exact: true })).toBeVisible();
  await org.getByLabel('Budget par cadeau').fill('20 €');
  await org.getByLabel('Date de l’échange').fill('2026-12-20T19:00');
  await org.getByLabel('Lieu').fill('Chez Emma');
  await org.getByLabel('Lieu').press('Tab');
  for (const [i, p] of PEOPLE.entries()) {
    if (i >= 3) await org.getByRole('button', { name: /Ajouter un participant/ }).click();
    for (const [field, value] of [['name', p.name], ['foyer', p.foyer], ['email', p.email], ['video', p.video], ['wish', p.wish]]) {
      if (!value) continue;
      const el = org.locator(`#p-${field}-${i}`);
      await el.fill(value);
      await el.press('Tab');
      await expect(org.locator(`#p-${field}-${i}`)).toHaveValue(value);
    }
  }
  await expect(org.getByLabel('…n’offre pas à').locator('option', { hasText: 'David' })).toHaveCount(1);
  await org.getByLabel('Cette personne…').selectOption('David');
  await org.getByLabel('…n’offre pas à').selectOption('Alice');
  await org.getByLabel('Dans les deux sens').uncheck();
  await org.getByRole('button', { name: 'Ajouter l’exclusion' }).click();
  await expect(org.getByText('David n’offre pas à Alice')).toBeVisible();

  await org.getByRole('button', { name: 'Lancer le tirage' }).click();
  await expect(org.getByText(/C’est tiré \(tirage n°1\)/)).toBeVisible();
  // Ni attribution ni lien personnel dans la page de l'organisateur, même dans le code HTML.
  expect(await org.content()).not.toMatch(/#c=[A-Za-z0-9_-]/);
  await expect(org.locator('main')).not.toContainText('Tu offres');
  await shot(org, '01-organisation');

  await org.getByRole('button', { name: 'Copier pour Google Sheets' }).click();
  const rows = (await org.evaluate(() => navigator.clipboard.readText())).split('\n').map((l) => l.split('\t'));
  expect(rows[0]).toEqual(['prenom', 'email', 'video', 'lien', 'envoye']);
  expect(rows).toHaveLength(5);
  await org.getByRole('button', { name: 'Copier le script' }).click();
  const script = await org.evaluate(() => navigator.clipboard.readText());
  expect(script).toContain('function envoyerTout()');
  expect(script).not.toMatch(/#c=[A-Za-z0-9_-]{20,}/); // aucun vrai lien dans le script

  // Ouverture de 2 liens, chacun sur un « téléphone » différent.
  const seen = {};
  for (const name of ['Alice', 'Bruno']) {
    const [, , , lien] = rows.find((r) => r[0] === name);
    const page = await (await browser.newContext({ viewport })).newPage();
    await page.goto(lien);
    await expect(page.getByText(`Salut ${name} !`)).toBeVisible();
    const frame = page.locator('.video iframe');
    if (name === 'Alice') await expect(frame).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/AbCdEfGhIjK');
    else await expect(frame).toHaveAttribute('src', /drive\.google\.com\/file\/d\/1AbCdEfGhIjKlMnOpQrStUvWxYz01234\/preview/);
    await expect(page.locator('.gift')).toHaveCount(0);
    await shot(page, `02-cadeau-ferme-${name.toLowerCase()}`);
    await page.getByRole('button', { name: 'Ouvre ton cadeau' }).click();
    await page.waitForTimeout(650);
    await shot(page, `03-animation-${name.toLowerCase()}`, 'allow');
    await expect(page.locator('.gift .name')).toBeVisible();
    const to = (await page.locator('.gift .name').innerText()).trim();
    expect(to).not.toBe(name);
    if (byName[to].foyer) expect(byName[to].foyer).not.toBe(byName[name].foyer);
    await expect(page.locator('.gift')).toHaveCount(1);
    if (byName[to].wish) await expect(page.locator('.gift .wish')).toHaveText(byName[to].wish);
    seen[name] = to;
    await shot(page, `04-revelation-${name.toLowerCase()}`);
  }
  expect(seen.Alice).not.toBe(seen.Bruno);

  // Lien abîmé : rien ne s'affiche.
  const broken = await (await browser.newContext({ viewport })).newPage();
  await broken.goto(rows[1][3].slice(0, -6));
  await expect(broken.getByText('Ce lien de cadeau est abîmé ou incomplet.')).toBeVisible();

  // Page du mail d'essai (participant fictif).
  await broken.goto('./#demo');
  await expect(broken.getByText('Salut Rudolph !')).toBeVisible();

  // Aperçu du mail HTML, avec un participant fictif et la vignette par défaut.
  const cfg = { title: 'Le Noël canadien des Fracasseurs de vieux', group: 'Fracasseurs de vieux', quand: 'dimanche 20 décembre 2026 à 19:00', place: 'Chez Emma', budget: '20 €', msg: '', appUrl: 'http://127.0.0.1:4173/' };
  await writeFile('captures/apercu-mail.html', mailHtml({ prenom: 'Rudolph', video: PEOPLE[1].video, lien: 'http://127.0.0.1:4173/#demo' }, cfg));
  await broken.goto('./captures/apercu-mail.html');
  await expect(broken.getByRole('link', { name: /Ouvre ton cadeau/ })).toBeVisible();
  await broken.screenshot({ path: `captures/${info.project.name}-mail-05-apercu-mail.png`, fullPage: true });
});
