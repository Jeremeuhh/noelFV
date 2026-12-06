// Ouverture 3D d'une case sur le vrai calendrier (cadeau.html), avec le GPU de la machine : la couche
// couvre toute la vue, le geste ouvre le paquet, puis la galerie prend la place proprement (plus de
// canvas, focus sur le titre) ; fermer pendant la 3D libère tout. Sans WebGL matériel, les tests sont
// sautés : la 2D est couverte par cadeau.spec.js.
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { newRun, login, shot, db } from './support.js';

// Chromium complet : WebGL sur le vrai GPU (le headless shell n'a que SwiftShader, refusé par la 3D).
test.use({ channel: 'chromium' });
test.describe.configure({ mode: 'serial' });

// Image de la case : un PNG de 1 pixel suffit à la galerie.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const TITLE = 'La surprise en 3D';

let run, user, ev;

/** Case ouverte depuis `daysAgo` jours, avec une image. */
async function addItem(title, daysAgo) {
  const { data: item, error } = await db.from('advent_items')
    .insert({ event_id: ev.id, unlock_at: new Date(Date.now() - daysAgo * 86_400_000).toISOString(), title }).select().single();
  if (error) throw error;
  const id = randomUUID();
  const path = `${ev.id}/advent/${item.id}/${id}.png`;
  const up = await db.storage.from('videos').upload(path, PNG, { contentType: 'image/png' });
  if (up.error) throw up.error;
  const media = await db.from('advent_media')
    .insert({ id, item_id: item.id, event_id: ev.id, kind: 'image', path, size: PNG.length, mime: 'image/png', width: 1, height: 1 });
  if (media.error) throw media.error;
}

test.beforeAll(async ({}, testInfo) => {
  run = newRun(testInfo);
  ev = await run.event();
  user = await run.user('Emma');
  await run.join(ev, user);
  await addItem(TITLE, 2); // ouverte jusqu'à la galerie
  await addItem('Le paquet refermé', 1); // fermée pendant la 3D
});
test.afterAll(async () => { await run?.cleanup(); });

/** Glissé vers le haut au centre de la vue : vrai toucher (CDP) sur mobile, souris sinon. */
async function swipeUp(page, touch) {
  const { width, height } = page.viewportSize();
  const x = width / 2;
  const ys = Array.from({ length: 13 }, (_, i) => height * (0.62 - (0.44 * i) / 12));
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    const send = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y == null ? [] : [{ x, y }] });
    await send('touchStart', ys[0]);
    for (const y of ys.slice(1)) await send('touchMove', y);
    await send('touchEnd');
    return;
  }
  await page.mouse.move(x, ys[0]);
  await page.mouse.down();
  for (const y of ys.slice(1)) await page.mouse.move(x, y);
  await page.mouse.up();
}

/** Connexion, puis le calendrier ; saute le test sans WebGL matériel. Renvoie la liste des erreurs. */
async function openCalendar(page) {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || /Content Security Policy/i.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page, user);
  const hardware = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return Boolean(gl) && !/swiftshader|llvmpipe|software/i.test(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  });
  test.skip(!hardware, 'pas de WebGL matériel ici : la 3D cède la place à la 2D');
  await page.goto(`cadeau.html?e=${ev.id}`);
  return errors;
}

const overlap = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test('case du jour : le paquet 3D s’ouvre en plein écran, puis la galerie prend la place', async ({ page, hasTouch }, testInfo) => {
  const errors = await openCalendar(page);
  await page.locator('.adv-cell--ready').first().click();
  const dialog = page.locator('dialog.adv-stage');
  const layer = dialog.locator('.g3d');
  await expect(layer).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });

  // La couche couvre toute la vue (le stage n'est qu'une colonne), le bouton Ouvrir a le focus.
  const { width, height } = page.viewportSize();
  const box = await layer.boundingBox();
  expect([box.x, box.y, box.width, box.height].map(Math.round)).toEqual([0, 0, width, height]);
  await expect(dialog.getByRole('button', { name: 'Ouvrir' })).toBeFocused();
  // Le bouton son de la 3D ne passe pas sous le Fermer du calendrier.
  const close = dialog.locator('.adv-stage__close');
  if (await close.isVisible()) expect(overlap(await close.boundingBox(), await layer.locator('.g3d__mute').boundingBox())).toBe(false);
  await page.waitForTimeout(1200); // fin de l'apparition
  await page.screenshot({ path: shot(`${testInfo.project.name}-calendrier3d-01-paquet`) });

  await swipeUp(page, hasTouch);
  await expect(layer).toHaveAttribute('data-state', /opening|done/);
  await page.waitForTimeout(700);
  await page.screenshot({ path: shot(`${testInfo.project.name}-calendrier3d-02-ouverture`) });

  // Puis la galerie : plus rien de la 3D, focus sur le titre, bouton Fermer de retour.
  await expect(dialog.getByRole('heading', { name: TITLE })).toBeFocused({ timeout: 10_000 });
  await expect(dialog.locator('.adv-opening3d, .g3d, canvas')).toHaveCount(0);
  await expect(dialog.locator('.adv-thumb')).toHaveCount(1);
  await expect(dialog.locator('.adv-stage__close')).toBeVisible();
  await page.screenshot({ path: shot(`${testInfo.project.name}-calendrier3d-03-galerie`) });
  await dialog.locator('.adv-stage__close').click();
  await expect(page.locator('.adv-cell--opened')).toHaveCount(1);
  expect(errors, 'aucune erreur ni violation CSP').toEqual([]);
});

test('fermer pendant la 3D : la couche et son contexte WebGL sont libérés', async ({ page }) => {
  const errors = await openCalendar(page);
  await page.locator('.adv-cell--ready').click();
  const dialog = page.locator('dialog.adv-stage');
  await expect(dialog.locator('.g3d')).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
  const close = dialog.locator('.adv-stage__close');
  test.skip(!(await close.isVisible()), 'Fermer masqué pendant l’ouverture : rien à fermer');
  await close.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.g3d, .adv-opening3d, .adv-opening')).toHaveCount(0); // ni 3D orpheline, ni 2D de repli
  await expect(page.locator('.adv-cell--opened')).toHaveCount(2); // l'ouverture est enregistrée quand même
  expect(errors, 'aucune erreur ni violation CSP').toEqual([]);
});
