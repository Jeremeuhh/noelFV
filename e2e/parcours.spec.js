import { test, expect } from '@playwright/test';

// Groupe fictif. Alice organise ET participe ; Alice/Bruno sont en couple, Chloé/David colocataires.
const PEOPLE = [['Alice', 'couple'], ['Bruno', 'couple'], ['Chloé', 'coloc'], ['David', 'coloc'], ['Emma', ''], ['Farid', '']];
const FOYER = Object.fromEntries(PEOPLE);

test('parcours complet : un lien ne révèle que sa propre attribution', async ({ browser }, info) => {
  const shot = (page, name) => page.screenshot({ path: `captures/${info.project.name}-${name}.png`, fullPage: true, animations: 'disabled' });
  const device = async () => {
    const ctx = await browser.newContext({ viewport: info.project.use.viewport });
    return ctx.newPage();
  };

  // 1. Création par l'organisatrice
  const org = await device();
  await org.goto('./');
  await shot(org, '01-accueil');
  await org.getByRole('button', { name: 'Créer en mode sans confiance' }).click();
  await org.getByLabel('Budget par cadeau').fill('20 €');
  await org.getByLabel('Date de l’échange').fill('2026-12-20T19:00');
  await org.getByLabel('Lieu').fill('Chez Emma');
  for (const [i, [name, foyer]] of PEOPLE.entries()) {
    if (i >= 3) await org.getByRole('button', { name: /Ajouter un participant/ }).click();
    await org.getByLabel(`Prénom ${i + 1}`).fill(name);
    await org.getByLabel(`Prénom ${i + 1}`).press('Tab');
    if (foyer) {
      await org.locator(`#p-foyer-${i}`).fill(foyer);
      await org.locator(`#p-foyer-${i}`).press('Tab');
    }
  }
  // Exclusion à sens unique : Emma n'offre pas à Farid (comme l'an dernier).
  await expect(org.getByLabel('…n’offre pas à').locator('option', { hasText: 'Farid' })).toHaveCount(1);
  await org.getByLabel('Cette personne…').selectOption('Emma');
  await org.getByLabel('…n’offre pas à').selectOption('Farid');
  await org.getByLabel('Dans les deux sens').uncheck();
  await org.getByRole('button', { name: 'Ajouter l’exclusion' }).click();
  await expect(org.getByText('Emma n’offre pas à Farid')).toBeVisible();
  await shot(org, '02-organisation');
  const joinUrl = await org.getByLabel('Lien d’inscription').inputValue();

  // 2. Inscriptions : chacun sur son appareil (Alice sur celui de l'organisatrice).
  const pages = {};
  const replies = [];
  for (const [name] of PEOPLE) {
    const page = name === 'Alice' ? org : await device();
    await page.goto(joinUrl);
    await page.getByLabel('Qui es-tu ?').selectOption(name);
    await page.getByLabel(/liste d’envies/).fill(`Idée cadeau de ${name}`);
    await page.getByRole('button', { name: 'Créer mon code' }).click();
    replies.push(await page.getByLabel('Ton lien-code').inputValue());
    if (name === 'Bruno') await shot(page, '03-inscription');
    pages[name] = page;
  }

  // 3. L'organisatrice colle les codes et lance le tirage.
  await org.goto(joinUrl.replace(/#.*/, ''));
  await org.getByRole('link', { name: 'Noël canadien' }).last().click();
  await org.getByLabel('Colle ici les messages reçus').fill(replies.map((r, i) => `[19:0${i}] ${r}`).join('\n'));
  await org.getByRole('button', { name: 'Ajouter les codes' }).click();
  await expect(org.getByText('Codes reçus : 6 / 6')).toBeVisible();
  await org.getByRole('button', { name: 'Lancer le tirage' }).click();
  const resultsUrl = await org.getByLabel('Lien du tirage').inputValue();
  await shot(org, '04-tirage-fait');
  // L'écran de l'organisatrice ne montre aucune attribution.
  await expect(org.locator('main')).not.toContainText('Tu offres');

  // 4. Chacun ouvre le même lien : il ne voit que sa propre attribution.
  const given = {};
  for (const [name] of PEOPLE) {
    const page = pages[name];
    await page.goto(resultsUrl);
    await expect(page.getByText(`Bonjour ${name}`)).toBeVisible();
    await expect(page.locator('.gift')).toHaveCount(0); // rien avant le clic
    await page.getByRole('button', { name: 'Découvrir à qui j’offre' }).click();
    const to = (await page.locator('.gift .name').innerText()).trim();
    await expect(page.locator('.gift .wish')).toHaveText(`Idée cadeau de ${to}`);
    await expect(page.locator('.gift')).toHaveCount(1);
    given[name] = to;
    if (name === 'Bruno') {
      const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Ajouter à mon agenda/ }).click()]);
      const ics = await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8');
      expect(ics).toContain('DTSTART:20261220T190000');
      expect(ics.replace(/LOCATION:.*/, '')).not.toContain(to); // le prénom tiré ne va pas dans l'agenda
    }
    if (name === 'Bruno' || name === 'Chloé') await shot(page, `05-revelation-${name === 'Bruno' ? 'bruno' : 'chloe'}`);
  }

  // Le tirage est valide : permutation, pas soi-même, foyers et exclusion respectés, pas de réciprocité.
  expect(Object.values(given).sort()).toEqual(PEOPLE.map(([n]) => n).sort());
  for (const [g, r] of Object.entries(given)) {
    expect(r).not.toBe(g);
    if (FOYER[g]) expect(FOYER[r]).not.toBe(FOYER[g]);
    expect(given[r]).not.toBe(g);
  }
  expect(given.Emma).not.toBe('Farid');

  // 5. Lien partagé par erreur : sur un appareil sans clé, il ne révèle rien.
  const stranger = await device();
  await stranger.goto(resultsUrl);
  await expect(stranger.getByRole('heading', { name: 'Rien à découvrir sur cet appareil' })).toBeVisible();
  await expect(stranger.locator('main')).not.toContainText('Tu offres');
  await shot(stranger, '06-lien-sans-cle');
});
