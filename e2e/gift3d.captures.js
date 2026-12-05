// Captures et vidéo de l'ouverture 3D, lancées à la main (hors suite de tests) :
//   GIFT3D_CAPTURES=<dossier> npm run test:gift3d
// Pour chaque format (375×812, 1280×800) et chaque papier : apparition, geste en cours, couvercle en l'air,
// lumière, fin (contenu révélé). L'ouverture est ralentie (?slow) pour viser les moments ; la vidéo est en
// temps réel, convertie en mp4 si ffmpeg est installé.
import { test, expect } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const OUT = process.env.GIFT3D_CAPTURES;
const SLOW = 8;
const VARIANTS = ['classique', 'rayures', 'pois', 'kraft'];
// Secondes d'animation après le relâché du ruban (le geste a déjà joué le début du clip).
const MOMENTS = [['3-couvercle', 0.36], ['4-lumiere', 0.85]];

test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

/** Tire le ruban à la souris d'un geste continu, de `from` à `to` (fractions de la hauteur), sans relâcher ; `press: false` prolonge le geste en cours. */
async function pull(page, from, to, ms, { press = true } = {}) {
  const { width, height } = page.viewportSize();
  const steps = Math.max(2, Math.round(ms / 16));
  if (press) {
    await page.mouse.move(width / 2, height * from);
    await page.mouse.down();
  }
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(width / 2, height * (from + ((to - from) * i) / steps));
    await page.waitForTimeout(ms / steps);
  }
}

const runEnded = (page) => page.waitForFunction(() => window.__gift3dDemo.runs.at(-1)?.ended, null, { timeout: 120_000 });

for (const variant of VARIANTS) {
  test(`captures ${variant}`, async ({ page }, info) => {
    const shot = (name) => page.screenshot({ path: join(OUT, `${info.project.name}-${variant}-${name}.png`) });
    await page.goto(`gift3d-demo.html?software&slow=${SLOW}&variant=${variant}`);
    await expect(page.locator('.g3d')).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
    await page.waitForTimeout(1200 * SLOW); // fin de l'apparition (montée et rebond)
    await shot('1-apparition');

    await pull(page, 0.6, 0.43, 300);
    await page.waitForTimeout(300);
    await shot('2-geste');
    await pull(page, 0.43, 0.2, 200, { press: false }); // jusqu'au bout : le ruban lâche, l'ouverture part
    await page.mouse.up();
    const released = Date.now();
    for (const [name, t] of MOMENTS) {
      await page.waitForTimeout(Math.max(0, released + t * SLOW * 1000 - Date.now()));
      await shot(name);
    }
    await runEnded(page);
    await expect(page.locator('.g3d-demo__reveal')).toBeVisible();
    await page.waitForTimeout(600);
    await shot('5-fin');
  });
}

test('vidéo en temps réel', async ({ browser }, info) => {
  const { viewport, deviceScaleFactor = 1, hasTouch, isMobile } = info.project.use;
  const size = { width: viewport.width * deviceScaleFactor, height: viewport.height * deviceScaleFactor };
  const dir = join(info.outputDir, 'video');
  const context = await browser.newContext({ viewport, deviceScaleFactor, hasTouch, isMobile, recordVideo: { dir, size } });
  const page = await context.newPage();
  await page.goto('http://localhost:4175/noelFV/gift3d-demo.html?software&variant=classique');
  await expect(page.locator('.g3d')).toHaveAttribute('data-state', 'ready', { timeout: 60_000 });
  await page.waitForTimeout(1800);
  await pull(page, 0.6, 0.48, 450); // un geste trop court : le ruban revient
  await page.mouse.up();
  await page.waitForTimeout(1000);
  await pull(page, 0.62, 0.22, 650);
  await page.mouse.up();
  await runEnded(page);
  await page.waitForTimeout(1800);
  await context.close();
  const webm = await page.video().path();
  const mp4 = join(OUT, `${info.project.name}-ouverture.mp4`);
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', webm, '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-movflags', '+faststart', mp4]);
    rmSync(dir, { recursive: true, force: true });
  } catch {
    console.warn(`ffmpeg indisponible : vidéo laissée en webm dans ${webm}`);
  }
});
