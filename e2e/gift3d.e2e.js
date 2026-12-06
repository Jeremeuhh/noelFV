// Ouverture 3D (src/gift3d) sur la page de démo, contre le build et sa CSP de production.
// WebGL tourne en logiciel (SwiftShader) : la démo est ouverte avec ?software.
import { test, expect } from '@playwright/test';

const DEMO = 'gift3d-demo.html?software';

const layer = (page) => page.locator('.g3d');
const run = (page) => page.evaluate(() => window.__gift3dDemo.runs.at(-1));
const ended = (page) => page.waitForFunction(() => window.__gift3dDemo.runs.at(-1)?.result, null, { timeout: 30_000 });

/** Ouvre une case de la grille et attend que le cadeau 3D soit prêt. */
async function openReady(page, variant = 'classique') {
  await page.goto(`${DEMO}&variant=${variant}`);
  await expect(layer(page)).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
}

/** Glissé vertical sur la couche 3D, de `from` à `to` (fractions de la hauteur) : souris ou vrai toucher (CDP). */
async function swipe(page, from, to, { touch = false, release = true } = {}) {
  const box = await layer(page).boundingBox();
  const x = box.x + box.width / 2;
  const at = (f) => box.y + box.height * f;
  const steps = 12;
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    const send = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y == null ? [] : [{ x, y }] });
    await send('touchStart', at(from));
    for (let i = 1; i <= steps; i++) await send('touchMove', at(from + ((to - from) * i) / steps));
    if (release) await send('touchEnd');
    return;
  }
  await page.mouse.move(x, at(from));
  await page.mouse.down();
  await page.mouse.move(x, at(to), { steps });
  if (release) await page.mouse.up();
}

let errors;
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
});
test.afterEach(async ({ page }) => {
  expect(errors, 'aucune erreur dans la console').toEqual([]);
  expect(await page.evaluate(() => window.__csp), 'aucune violation CSP').toEqual([]);
});

test('la page de test porte la CSP de production', async ({ page }) => {
  await page.goto(DEMO);
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  expect(csp).toContain("script-src 'self'");
  expect(csp).not.toContain('unsafe-eval');
});

test('glisser vers le haut ouvre le cadeau : la promesse se résout après l’ouverture', async ({ page, hasTouch }) => {
  await openReady(page, 'pois');
  await expect(page.locator('.g3d__open')).toBeVisible();
  await expect(layer(page)).toHaveAttribute('aria-label', 'Cadeau du 4 déc.');

  await swipe(page, 0.62, 0.18, { touch: hasTouch });
  await expect(layer(page)).toHaveAttribute('data-state', /opening|done/);
  await ended(page);

  const r = await run(page);
  expect(r.result).toBe('resolved');
  expect(r.opened, 'onOpened appelé pendant l’ouverture').toBeGreaterThan(r.gesture - 1000);
  expect(r.ended).toBeGreaterThan(r.opened);
  expect(r.ended - r.gesture, 'moins de 3 s entre le geste et la fin').toBeLessThan(3000);
  expect(r.layers, 'la couche 3D est retirée').toBe(0);
  await expect(page.locator('.g3d-demo__reveal')).toHaveAttribute('data-mode', '3D');
  await expect(page.locator('.g3d-demo__again')).toBeFocused();
});

test('un geste trop court revient en place, sans ouvrir', async ({ page, hasTouch }) => {
  await openReady(page);
  await swipe(page, 0.6, 0.55, { touch: hasTouch }); // assez court et sous le seuil du glissé rapide
  await expect(layer(page)).toHaveAttribute('data-state', 'ready');
  await expect
    .poll(() => page.locator('.g3d__meter').evaluate((m) => Number(m.style.getPropertyValue('--pull') || 0)))
    .toBe(0);
  expect((await run(page)).result).toBeUndefined();
});

test('la jauge suit le geste en cours', async ({ page }) => {
  await openReady(page);
  await swipe(page, 0.62, 0.5, { release: false });
  await expect(layer(page)).toHaveAttribute('data-state', 'pulling');
  const meter = page.locator('.g3d__meter');
  const pull = Number(await meter.getAttribute('aria-valuenow'));
  expect(pull).toBeGreaterThan(10);
  expect(pull).toBeLessThan(100);
  await page.mouse.up();
});

test('clavier : « Ouvrir » a le focus et Entrée ouvre le cadeau', async ({ page }) => {
  await openReady(page, 'kraft');
  await expect(page.getByRole('button', { name: 'Ouvrir' })).toBeFocused();
  await page.keyboard.press('Enter');
  await ended(page);
  const r = await run(page);
  expect(r.result).toBe('resolved');
  expect(r.ended - r.gesture).toBeLessThan(3000);
  expect(r.layers).toBe(0);
});

test('sans WebGL : rejet immédiat, repli 2D, rien de la 3D n’est téléchargé', async ({ page }) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      return /webgl/.test(type) ? null : get.call(this, type, ...rest);
    };
  });
  const heavy = [];
  page.on('request', (req) => /scene-.*\.js|\.glb$/.test(req.url()) && heavy.push(req.url()));
  await page.goto(`${DEMO}&variant=etoiles`);
  await ended(page);
  const r = await run(page);
  expect(r).toMatchObject({ result: 'rejected', reason: 'webgl', layers: 0 });
  expect(r.ended - r.started, 'rejet immédiat').toBeLessThan(1000);
  await expect(page.locator('.g3d-demo__reveal')).toHaveAttribute('data-mode', '2D');
  expect(heavy, 'ni le moteur 3D ni le modèle').toEqual([]);
});

test('WebGL émulé en logiciel (SwiftShader) : rejet « webgl » sans ?software, repli 2D', async ({ page }) => {
  await page.goto('gift3d-demo.html?variant=pois');
  await ended(page);
  expect(await run(page)).toMatchObject({ result: 'rejected', reason: 'webgl', layers: 0 });
  await expect(page.locator('.g3d-demo__reveal')).toHaveAttribute('data-mode', '2D');
});

test('prefers-reduced-motion : rejet immédiat, repli 2D', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${DEMO}&variant=rayures`);
  await ended(page);
  expect(await run(page)).toMatchObject({ result: 'rejected', reason: 'reduced-motion', layers: 0 });
  await expect(page.locator('.g3d-demo__reveal')).toHaveAttribute('data-mode', '2D');
});

test('modèle introuvable : rejet « load », la couche est retirée', async ({ page }) => {
  await page.route('**/*.glb', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto(`${DEMO}&variant=flocons`);
  await ended(page);
  expect(await run(page)).toMatchObject({ result: 'rejected', reason: 'load', layers: 0 });
  await expect(page.locator('.g3d-demo__reveal')).toHaveAttribute('data-mode', '2D');
  // Le 404 voulu est le seul message attendu dans la console.
  errors = errors.filter((e) => !/status of 404/.test(e));
});

test('annulé pendant le chargement : rejet AbortError sans attendre le modèle', async ({ page }) => {
  let unblock;
  const held = new Promise((resolve) => (unblock = resolve));
  await page.route('**/*.glb', async (route) => {
    await held; // modèle bloqué : l'annulation tombe en plein téléchargement
    await route.continue().catch(() => {});
  });
  await page.goto(`${DEMO}&variant=papillote`);
  await expect(layer(page)).toHaveAttribute('data-state', 'loading');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await run(page)).reason).toBe('AbortError');
  await expect(layer(page)).toHaveCount(0);
  unblock();
});

test('un clic droit ne tire pas le ruban', async ({ page }) => {
  await openReady(page);
  const box = await layer(page).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.6);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.1, { steps: 8 });
  await page.mouse.up({ button: 'right' });
  await expect(layer(page)).toHaveAttribute('data-state', 'ready');
  expect((await run(page)).result).toBeUndefined();
});

test('Échap annule : la couche disparaît et la promesse est rejetée (AbortError)', async ({ page }) => {
  await openReady(page, 'ecossais');
  await page.keyboard.press('Escape');
  await expect(page.locator('.g3d-demo__stage')).toBeHidden();
  await expect(layer(page)).toHaveCount(0);
  await expect.poll(async () => (await run(page)).reason).toBe('AbortError');
});
