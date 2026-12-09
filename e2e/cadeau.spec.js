// P3 : calendrier de l'Avent et grand cadeau, sur cadeau.html?e=<id> (le lien du mail « Le tirage
// est fait »). L'admin crée des cases et y dépose photos et vidéos ; un participant ouvre la case du
// jour (animation, galerie, visionneuse, lecteur, téléchargement), puis le grand cadeau (booster
// sans carte vidéo).
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { newRun, login, shot, db, PASSWORD } from './support.js';

test.describe.configure({ mode: 'serial' });

let run, ev, alice, bruno, chloe, david, items;
const CLIP = { name: 'clip.mp4', mimeType: 'video/mp4', buffer: readFileSync('e2e/fixtures/clip.mp4') };
const SIGNED = /\/storage\/v1\/object\/sign\/videos\//;
// Date de Paris à n jours d'aujourd'hui, au format des champs date.
const parisDay = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(Date.now() + n * 86_400_000));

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

// Aucune violation de CSP (img-src, media-src, connect-src vers Supabase, styles posés par GSAP),
// aucune erreur dans la console ni dans la page pendant le test.
const watch = (page) => {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || /Content Security Policy/i.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
};
const booster = (page) => page.locator('.nc-booster').first();
const openButton = (page) => page.getByRole('button', { name: 'Découvrir à qui j’offre' });
// Captures : après les animations d'entrée de la page (les animations infinies du décor exceptées).
const settle = (page) => page.evaluate(() => Promise.all(document.getAnimations()
  .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
const snap = async (page, name, fullPage = true) => {
  await settle(page);
  await page.screenshot({ path: shot(name), fullPage });
};
const firstSection = (page) => page.locator('#app > section').first();
const mediaOf = async (itemId) => (await db.from('advent_media')
  .select('id, kind, path, poster_path, mime, position, width, height').eq('item_id', itemId).order('position')).data;

test('avant le tirage : calendrier vide, grand cadeau en attente', async ({ page }, testInfo) => {
  await login(page, bruno);
  await page.goto(`cadeau.html?e=${ev.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ton Noël');
  await expect(page.getByRole('heading', { name: 'Calendrier de l’Avent' })).toBeVisible();
  await expect(page.getByText('Les cases arrivent bientôt')).toBeVisible();
  await expect(page.getByText('Le tirage n’est pas encore fait')).toBeVisible();
  await snap(page, `${testInfo.project.name}-cadeau-01-attente`);
});

test('admin : cases en heure de Paris, photos allégées, vidéo en TUS, refus clairs, ordre et retrait', async ({ page }, testInfo) => {
  const errors = watch(page);
  await login(page, alice);
  const photo = await page.screenshot(); // un vrai PNG, décodable par le navigateur
  await page.goto(`admin.html?e=${ev.id}`);
  const card = page.locator('#bloc-advent');
  await expect(card.getByRole('heading', { name: 'Calendrier de l’Avent (0 case)' })).toBeVisible();

  // Case d'hier à 8 h (débloquée), puis une case lointaine, sans titre (fermée).
  await page.locator('#adv-date').fill(parisDay(-1));
  await page.locator('#adv-time').fill('08:00');
  await page.locator('#adv-title').fill('Le sapin');
  await page.getByRole('button', { name: 'Ajouter la case' }).click();
  await expect(card).toContainText('ajoutée : dépose-y des photos et des vidéos.');
  await card.getByText('Nouvelle case').click();
  await page.locator('#adv-date').fill('2099-12-24');
  await page.locator('#adv-time').fill('18:30');
  await page.getByRole('button', { name: 'Ajouter la case' }).click();
  await expect(card.getByRole('heading', { name: 'Calendrier de l’Avent (2 cases)' })).toBeVisible();
  items = (await db.from('advent_items').select('id, unlock_at, title').eq('event_id', ev.id).order('unlock_at')).data;
  expect(items[1]).toMatchObject({ unlock_at: '2099-12-24T17:30:00+00:00', title: null });
  expect(items[0].title).toBe('Le sapin');

  // Refus lisibles : format inconnu, HEIC que Chromium ne sait pas décoder.
  const first = card.locator('.adv-admin__item').first();
  await first.locator('input[type=file]').setInputFiles([
    { name: 'film.avi', mimeType: 'video/x-msvideo', buffer: Buffer.from('pas une vidéo') },
    { name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer: Buffer.from('pas lisible') },
  ]);
  await expect(card).toContainText('« film.avi » n’est ni une photo');
  await expect(card).toContainText('exporte la photo en JPEG');

  // Envoi multiple : la photo part en WebP, la vidéo en TUS avec son affiche.
  await first.locator('input[type=file]').setInputFiles([{ name: 'photo.png', mimeType: 'image/png', buffer: photo }, CLIP]);
  await expect(card).toContainText('2 fichiers ajoutés à la case du', { timeout: 60_000 });
  let media = await mediaOf(items[0].id);
  expect(media.map((m) => [m.kind, m.mime, m.position])).toEqual([['image', 'image/webp', 0], ['video', 'video/mp4', 1]]);
  expect(media[0].path).toBe(`${ev.id}/advent/${items[0].id}/${media[0].id}.webp`);
  expect(media[0].width).toBeGreaterThan(0);
  expect(media[1].poster_path).toBe(`${ev.id}/advent/${items[0].id}/${media[1].id}-poster.jpg`);
  await expect(first.locator('img.adv-admin__thumb')).toHaveCount(2);

  // Ordre : la vidéo passe devant la photo.
  await first.getByRole('button', { name: 'Monter : Vidéo 2' }).click();
  await expect(card).toContainText('Ordre enregistré.');
  media = await mediaOf(items[0].id);
  expect(media.map((m) => m.kind)).toEqual(['video', 'image']);
  await expect(first.getByRole('button', { name: 'Monter : Vidéo 1' })).toBeDisabled();

  // Titre modifié ; deux photos dans la case fermée, puis une retirée (fichier compris).
  await first.getByText('Modifier le titre ou le petit mot').click();
  await first.getByLabel('Titre (facultatif)').fill('Le sapin de mamie');
  await first.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(card).toContainText('enregistrée : titre et petit mot à jour.');
  const second = card.locator('.adv-admin__item').nth(1);
  await second.locator('input[type=file]').setInputFiles([
    { name: 'a.png', mimeType: 'image/png', buffer: photo }, { name: 'b.png', mimeType: 'image/png', buffer: photo }]);
  await expect(card).toContainText('2 fichiers ajoutés à la case du 24 déc. à 18 h 30', { timeout: 30_000 });
  await second.getByRole('button', { name: 'Retirer : Photo 2' }).click();
  await second.getByRole('button', { name: 'Confirmer : Photo 2' }).click();
  await expect(card).toContainText('Photo 2 retirée du 24 déc.');
  expect(await mediaOf(items[1].id)).toHaveLength(1);
  const { data: left } = await db.storage.from('videos').list(`${ev.id}/advent/${items[1].id}`);
  expect(left).toHaveLength(1);
  await snap(page, `${testInfo.project.name}-admin-06-avent`);
  expect(errors).toEqual([]);
});

test('participant : case fermée illisible, case du jour ouverte, galerie, visionneuse, lecteur', async ({ page }, testInfo) => {
  // Même avec le chemin exact, une photo d'une case fermée ne se signe ni ne se télécharge.
  const asBruno = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  await asBruno.auth.signInWithPassword({ email: bruno.email, password: PASSWORD });
  const [locked] = await mediaOf(items[1].id);
  const signed = await asBruno.storage.from('videos').createSignedUrl(locked.path, 60);
  expect(signed.data).toBeNull();
  expect((await asBruno.storage.from('videos').download(locked.path)).data).toBeNull();
  const { data: cal } = await asBruno.rpc('advent_calendar', { p_event_id: ev.id });
  expect(cal.find((c) => c.id === items[1].id)).toMatchObject({ unlocked: false, title: null });
  expect(cal.find((c) => c.id === items[1].id).media ?? []).toEqual([]);

  const errors = watch(page);
  await login(page, bruno);
  await page.goto(`cadeau.html?e=${ev.id}`);
  await expect(page.locator('.adv-cell')).toHaveCount(2);
  await expect(page.locator('.adv-cell--ready')).toHaveCount(1);
  await expect(page.locator('.adv-cell--locked')).toHaveCount(1);
  await snap(page, `${testInfo.project.name}-cadeau-02-calendrier`);
  await page.locator('.adv-cell--locked').click();
  await expect(page.getByText(/Patience : cette case s’ouvre le \S+ 24 décembre à 18\sh\s30\./)).toBeVisible();

  // Ouverture : animation, puis la galerie (vidéo d'abord, photo ensuite).
  await page.locator('.adv-cell--ready').click();
  const stage = page.locator('dialog.adv-stage');
  await expect(stage.locator('.adv-opening')).toBeVisible();
  await page.waitForTimeout(700); // le paquet est arrivé, avant l'éclat
  await page.screenshot({ path: shot(`${testInfo.project.name}-cadeau-03-ouverture`) });
  await expect(stage.getByRole('heading', { name: 'Le sapin de mamie' })).toBeVisible({ timeout: 10_000 });
  await expect(stage.locator('.adv-thumb')).toHaveCount(2);
  await expect(stage.locator('.adv-thumb img').first()).toHaveAttribute('src', SIGNED);
  await snap(page, `${testInfo.project.name}-cadeau-04-galerie`, false);
  await expect.poll(async () => (await db.from('advent_openings').select('user_id').eq('item_id', items[0].id)).data.length).toBe(1);

  // Visionneuse : la photo en grand, téléchargeable sous un nom lisible.
  await stage.locator('.adv-thumb').nth(1).click();
  const viewer = page.locator('dialog.adv-viewer');
  await expect(viewer.locator('img.adv-viewer__img')).toHaveAttribute('src', SIGNED);
  await expect(viewer.getByText('2 / 2')).toBeVisible();
  const link = viewer.getByRole('link', { name: 'Télécharger' });
  await expect(link).toHaveAttribute('download', /^noel-e2e.*-2\.webp$/);
  const dl = await page.request.get(await link.getAttribute('href'));
  expect(dl.status()).toBe(200);
  expect(dl.headers()['content-disposition']).toContain('attachment');
  await snap(page, `${testInfo.project.name}-cadeau-05-visionneuse`, false);

  // Clavier : flèche vers la vidéo, lue dans le lecteur du cadeau ; Échap ferme le lecteur.
  await page.keyboard.press('ArrowRight');
  await expect(viewer.getByText('1 / 2')).toBeVisible();
  await viewer.getByRole('button', { name: 'Regarder la vidéo' }).click();
  const player = page.getByRole('dialog', { name: 'Vidéo', exact: true });
  const video = player.locator('video');
  await expect(video).toHaveAttribute('src', SIGNED);
  await expect(video).toHaveAttribute('poster', /-poster\.jpg/);
  await video.evaluate((v) => { v.muted = true; return v.play(); });
  await expect.poll(() => video.evaluate((v) => v.currentTime)).toBeGreaterThan(0);
  await snap(page, `${testInfo.project.name}-cadeau-06-video`, false);
  await page.keyboard.press('Escape');
  await expect(player).toBeHidden();

  // Balayage vers la gauche, même sur l'affiche : média suivant, sans ouvrir le lecteur.
  const box = await viewer.locator('.adv-viewer__slide').boundingBox();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(viewer.getByText('2 / 2')).toBeVisible();
  await expect(player).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await stage.getByRole('button', { name: 'Fermer' }).click();
  await expect(page.locator('.adv-cell--opened')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('grand cadeau : en tête tant qu’il n’est pas ouvert, booster sans carte vidéo, ouverture enregistrée', async ({ page }, testInfo) => {
  // Tirage posé en base : Bruno -> Chloé -> David -> Alice -> Bruno.
  await db.from('events').update({ status: 'drawn', draw_version: 1 }).eq('id', ev.id);
  const cycle = [bruno, chloe, david, alice];
  await db.from('assignments').insert(cycle.map((g, i) => ({ event_id: ev.id, version: 1, giver_id: g.id, receiver_id: cycle[(i + 1) % 4].id })));
  const errors = watch(page);
  await login(page, bruno);
  await page.goto(`cadeau.html?e=${ev.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Découvre à qui tu offres');
  await expect(firstSection(page)).toHaveClass(/big-gift--pending/);
  await expect(booster(page)).toHaveAttribute('data-state', 'closed');
  await expect(page.locator('.nc-card')).toHaveCount(1);
  await expect(page.locator('.nc-card--video')).toHaveCount(0);
  await snap(page, `${testInfo.project.name}-cadeau-07-grand-cadeau`);
  await openButton(page).click();
  await expect(booster(page)).toHaveAttribute('data-state', 'revealed', { timeout: 8000 });
  await expect(page.getByRole('heading', { name: 'Tu offres un cadeau à Chloé' })).toBeVisible();
  await expect(page.locator('.nc-card__wishes')).toHaveText('Des chaussettes en laine');
  await expect(page.locator('.nc-card__msg')).toHaveText('Pulls moches obligatoires.');
  await expect(page.locator('.nc-card__dl')).toContainText(/25\s€/);
  await snap(page, `${testInfo.project.name}-cadeau-08-ouvert`);
  await expect.poll(async () => (await db.from('assignments').select('opened_at')
    .eq('event_id', ev.id).eq('giver_id', bruno.id).single()).data.opened_at).not.toBeNull();

  // Déjà ouvert : le calendrier repasse en tête, les cartes s'affichent d'emblée.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ton Noël');
  await expect(firstSection(page)).toHaveClass(/advent/);
  await expect(booster(page)).toHaveAttribute('data-state', 'revealed');
  await expect(page.getByRole('button', { name: 'Rejouer l’ouverture' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('date d’ouverture future : patience pour le cadeau, calendrier ouvert ; compteur et suppression côté admin', async ({ page }) => {
  await db.from('events').update({ reveal_at: '2099-12-24T17:00:00Z' }).eq('id', ev.id);
  await login(page, david);
  await page.goto(`cadeau.html?e=${ev.id}`);
  await expect(page.getByText('Tu découvriras à qui tu offres ton cadeau le')).toBeVisible();
  await expect(page.locator('.nc-booster')).toHaveCount(0);
  await expect(page.locator('.adv-cell--ready')).toHaveCount(1);

  await page.getByRole('button', { name: 'Déconnexion' }).click();
  await expect(page.getByRole('link', { name: 'Connexion' })).toBeVisible();
  await login(page, alice);
  await page.goto(`admin.html?e=${ev.id}`);
  const card = page.locator('#bloc-advent');
  await expect(card.locator('.adv-admin__item').first()).toContainText('ouverte par 1 participant sur 4');
  await card.getByRole('button', { name: /^Supprimer la case : case du 24 déc\./ }).click();
  await card.getByRole('button', { name: /^Confirmer : la case et ses médias/ }).click();
  await expect(card).toContainText('Case du 24 déc. à 18 h 30 supprimée.');
  expect((await db.from('advent_items').select('id').eq('id', items[1].id)).data).toEqual([]);
  const { data: left } = await db.storage.from('videos').list(`${ev.id}/advent/${items[1].id}`);
  expect(left ?? []).toEqual([]);
});
