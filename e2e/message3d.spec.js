// Petit mot d'une case ouverte en 3D, sur le vrai calendrier (cadeau.html) avec le GPU de la machine :
// le geste ouvre le paquet (couvercle en l'air, lumière), puis le mot s'affiche au-dessus de la galerie.
// Sans WebGL matériel, le test est sauté : la 2D est couverte par message.spec.js.
import { test, expect } from '@playwright/test';
import { newRun, login, shot, db, samplePhotos, addPhoto } from './support.js';

// Chromium complet : WebGL sur le vrai GPU (le headless shell n'a que SwiftShader, refusé par la 3D).
test.use({ channel: 'chromium' });

const TITLE = 'Les boules du grenier';
const WORDS = 'Ce matin, on a sorti les boules du grenier.\nLa plus vieille date de 1974 : elle a fait\nle Noël de vos arrière-grands-parents.\n\nÀ ce soir, autour du sapin !';

let run, user, ev;

test.beforeAll(async ({ browser }, testInfo) => {
  const photos = await samplePhotos(browser, [['🎄', '#f7dc9b', '#8f2a1f'], ['⛄', '#e8f1f5', '#2f5d73'], ['🎁', '#ffe1c2', '#1f5a46']]);
  run = newRun(testInfo);
  ev = await run.event();
  user = await run.user('Emma');
  await run.join(ev, user);
  // Case d'hier, sans mail (notify = false : la tâche pg_cron ne la prend pas).
  const { data: item, error } = await db.from('advent_items')
    .insert({ event_id: ev.id, unlock_at: new Date(Date.now() - 86_400_000).toISOString(), title: TITLE, message: WORDS, notify: false })
    .select('id').single();
  if (error) throw error;
  for (const [i, png] of photos.entries()) await addPhoto(ev.id, item.id, png, i);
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

test('case ouverte en 3D : le paquet s’ouvre, puis le petit mot au-dessus de la galerie', async ({ page, hasTouch }, testInfo) => {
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

  await page.locator('.adv-cell--ready').click();
  const dialog = page.locator('dialog.adv-stage');
  const layer = dialog.locator('.g3d');
  await expect(layer).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
  await page.waitForTimeout(1200); // fin de l'apparition
  await swipeUp(page, hasTouch);
  await expect(layer).toHaveAttribute('data-state', /opening|done/);
  await page.waitForTimeout(350); // couvercle en l'air dans la lumière, avant le flash final
  await page.screenshot({ path: shot(`${testInfo.project.name}-message3d-01-ouverture-3d`) });

  // Puis la case : plus rien de la 3D, le mot en texte brut, la galerie juste en dessous.
  await expect(dialog.getByRole('heading', { name: TITLE })).toBeFocused({ timeout: 10_000 });
  await expect(dialog.locator('.adv-opening3d, .g3d, canvas')).toHaveCount(0);
  const letter = dialog.locator('.adv-letter');
  expect(await letter.locator('.adv-letter__text').innerText()).toBe(WORDS);
  await expect(dialog.locator('.adv-thumb img')).toHaveCount(3);
  const [a, g] = [await letter.boundingBox(), await dialog.locator('.adv-gallery').boundingBox()];
  expect(a.y + a.height).toBeLessThanOrEqual(g.y);
  await page.evaluate(() => Promise.all([...document.querySelectorAll('.adv-thumb img')].map((i) => i.decode().catch(() => {}))));
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((x) => x.effect?.getComputedTiming().iterations !== Infinity).map((x) => x.finished.catch(() => {}))));
  await page.screenshot({ path: shot(`${testInfo.project.name}-message3d-02-mot-et-galerie`) });
  await dialog.locator('.adv-stage__close').click();
  await expect(page.locator('.adv-cell--opened')).toHaveCount(1);
  expect(errors, 'aucune erreur ni violation CSP').toEqual([]);
});
