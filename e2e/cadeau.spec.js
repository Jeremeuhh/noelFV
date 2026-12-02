// P3 : vidéo déposée par l'admin (TUS), page cadeau (attente, ouverture, vidéo, ouverture enregistrée).
import { test, expect } from '@playwright/test';
import { newRun, login, shot, db } from './support.js';

test.describe.configure({ mode: 'serial' });

let run, ev, alice, bruno, chloe, david;
const CLIP = 'e2e/fixtures/clip.mp4';

test.beforeAll(async ({}, testInfo) => {
  run = newRun(testInfo);
  ev = await run.event({ message: 'Pulls moches obligatoires.' });
  alice = await run.user('Alice', { admin: true });
  [bruno, chloe, david] = await Promise.all(['Bruno', 'Chloé', 'David'].map((n) => run.user(n)));
  await run.join(ev, alice);
  await run.join(ev, bruno);
  await run.join(ev, chloe, { wishes: 'Des chaussettes en laine' });
  await run.join(ev, david);
});
test.afterAll(async () => { await run?.cleanup(); });

// Aucune violation de CSP (media-src, connect-src vers Supabase) pendant le test.
const watchCsp = (page) => {
  const errors = [];
  page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) errors.push(m.text()); });
  return errors;
};

test('avant le tirage : page d’attente', async ({ page }, testInfo) => {
  await login(page, bruno);
  await page.goto(`cadeau.html?e=${ev.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Patience…');
  await expect(page.getByText('Le tirage n’est pas encore fait')).toBeVisible();
  await page.screenshot({ path: shot(`${testInfo.project.name}-cadeau-01-attente`), fullPage: true });
});

test('admin : format refusé avec l’aide HandBrake, puis vidéo envoyée en TUS', async ({ page }, testInfo) => {
  const csp = watchCsp(page);
  await login(page, alice);
  await page.goto(`admin.html?e=${ev.id}`);
  const input = page.getByLabel('Vidéo de Bruno');
  await input.setInputFiles({ name: 'film.avi', mimeType: 'video/x-msvideo', buffer: Buffer.from('pas une vidéo') });
  await expect(page.getByText('Bruno : Ce fichier n’est pas une vidéo MP4 ou MOV')).toBeVisible();
  await expect(page.getByText('Préréglage (Preset) : General › Fast 720p30.')).toBeVisible();
  await input.setInputFiles(CLIP);
  await expect(page.getByText('Vidéo de Bruno envoyée (18 Ko).')).toBeVisible();
  await expect(page.getByText('Vidéo déposée · 18 Ko')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Vidéos (1/4)' })).toBeVisible();
  const { data } = await db.from('videos').select('path, size, mime').eq('event_id', ev.id).eq('user_id', bruno.id).single();
  expect(data).toEqual({ path: `${ev.id}/${bruno.id}.mp4`, size: 18112, mime: 'video/mp4' });
  const { data: files } = await db.storage.from('videos').list(ev.id);
  expect(files.map((f) => f.name)).toEqual([`${bruno.id}.mp4`]);
  expect(csp).toEqual([]);
  await page.screenshot({ path: shot(`${testInfo.project.name}-admin-05-videos`), fullPage: true });
});

test('ouverture : destinataire, envies, vidéo lisible et téléchargeable, ouverture enregistrée', async ({ page }, testInfo) => {
  // Tirage posé en base : Bruno -> Chloé -> David -> Alice -> Bruno.
  await db.from('events').update({ status: 'drawn', draw_version: 1 }).eq('id', ev.id);
  const cycle = [bruno, chloe, david, alice];
  await db.from('assignments').insert(cycle.map((g, i) => ({ event_id: ev.id, version: 1, giver_id: g.id, receiver_id: cycle[(i + 1) % 4].id })));
  const csp = watchCsp(page);
  await login(page, bruno);
  await page.goto(`cadeau.html?e=${ev.id}`);
  const present = page.getByRole('button', { name: 'Ouvre ton cadeau' });
  await expect(present).toBeVisible();
  await page.screenshot({ path: shot(`${testInfo.project.name}-cadeau-02-ferme`), fullPage: true });
  await present.click();
  await expect(page.getByRole('heading', { name: 'Chloé' })).toBeFocused();
  await expect(page.getByText('Des chaussettes en laine')).toBeVisible();
  await expect(page.getByText('Pulls moches obligatoires.')).toBeVisible();
  await expect(page.getByText('25 €')).toBeVisible();

  const video = page.locator('video.clip');
  await expect(video).toHaveAttribute('src', /\/storage\/v1\/object\/sign\/videos\//);
  await expect(video).toHaveAttribute('poster', /video-.*\.jpg$/);
  await expect(video).toHaveAttribute('playsinline', '');
  const play = await page.request.get(await video.getAttribute('src'));
  expect(play.status()).toBe(200);
  const link = page.getByRole('link', { name: 'Télécharger la vidéo' });
  await expect(link).toHaveAttribute('download', /^noel-e2e.*\.mp4$/);
  const dl = await page.request.get(await link.getAttribute('href'));
  expect(dl.status()).toBe(200);
  expect(dl.headers()['content-disposition']).toContain('attachment');
  expect((await dl.body()).length).toBe(18112);

  await expect.poll(async () => (await db.from('assignments').select('opened_at')
    .eq('event_id', ev.id).eq('giver_id', bruno.id).single()).data.opened_at).not.toBeNull();
  await page.screenshot({ path: shot(`${testInfo.project.name}-cadeau-03-ouvert`), fullPage: true });

  // Déjà ouvert : la carte s'affiche directement ; « Masquer » referme le paquet.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Chloé' })).toBeVisible();
  await page.getByRole('button', { name: 'Masquer' }).click();
  await expect(page.getByRole('button', { name: 'Ouvre ton cadeau' })).toBeFocused();
  expect(csp).toEqual([]);
});

test('sans vidéo : message d’attente ; date d’ouverture future : patience', async ({ page }) => {
  await login(page, chloe);
  await page.goto(`cadeau.html?e=${ev.id}`);
  await page.getByRole('button', { name: 'Ouvre ton cadeau' }).click();
  await expect(page.getByRole('heading', { name: 'David' })).toBeFocused();
  await expect(page.getByText('Ta vidéo arrive bientôt.')).toBeVisible();
  await expect(page.getByText('Pas de liste d’envies')).toBeVisible();

  await db.from('events').update({ reveal_at: '2099-12-24T17:00:00Z' }).eq('id', ev.id);
  await page.getByRole('button', { name: 'Déconnexion' }).click();
  await expect(page.getByRole('link', { name: 'Connexion' })).toBeVisible();
  await login(page, david);
  await page.goto(`cadeau.html?e=${ev.id}`);
  await expect(page.getByText('Ton cadeau s’ouvrira le')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ouvre ton cadeau' })).toHaveCount(0);
});
