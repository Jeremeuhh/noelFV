// Parcours du module booster sur la page de démo (données fictives).
import { test, expect } from '@playwright/test';

const SHOTS = process.env.AIBOX_SCRATCH_DIR ? `${process.env.AIBOX_SCRATCH_DIR}/captures` : 'test-results/booster-captures';
const DEMO = 'booster-demo.html';

const booster = (page) => page.locator('.nc-booster');
const opened = (page) => page.evaluate(() => window.__booster.opened);
const openButton = (page) => page.getByRole('button', { name: 'Découvrir à qui j’offre' });
const replayButton = (page) => page.getByRole('button', { name: 'Rejouer l’ouverture' });

// Points de départ et d'arrivée d'un glissé sur la bande du haut.
async function strip(page) {
  const box = await page.locator('.nc-pack').boundingBox();
  return { y: box.y + box.height * 0.08, x0: box.x + box.width * 0.06, x1: box.x + box.width * 0.98 };
}

/** Glissé à la souris jusqu'à la fraction `to` de la largeur ; renvoie le relâchement. */
async function mouseTear(page, to = 1) {
  const { y, x0, x1 } = await strip(page);
  await page.mouse.move(x0, y);
  await page.mouse.down();
  await page.mouse.move(x0 + (x1 - x0) * to, y, { steps: 16 });
  return () => page.mouse.up();
}

/** Vrai glissé tactile (événements touch de Chromium, via CDP). */
async function touchTear(page) {
  const { y, x0, x1 } = await strip(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x == null ? [] : [{ x, y }] });
  await touch('touchStart', x0);
  for (let i = 1; i <= 14; i++) await touch('touchMove', x0 + ((x1 - x0) * i) / 14);
  await touch('touchEnd');
}

let errors;
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
});
test.afterEach(() => {
  expect(errors, 'aucune erreur dans la console').toEqual([]);
});

test('glisser sur la bande ouvre le paquet et révèle les deux cartes', async ({ page }) => {
  await page.goto(DEMO);
  await expect(booster(page)).toHaveAttribute('data-state', 'closed');
  await expect(page.locator('.nc-booster__cards')).toBeHidden();

  const release = await mouseTear(page, 1);
  await release();
  await expect(booster(page)).toHaveAttribute('data-state', 'revealed', { timeout: 8000 });

  await expect(page.getByRole('heading', { name: 'Tu offres un cadeau à Chloé' })).toBeVisible();
  await expect(page.locator('.nc-card__wishes')).toContainText('roman policier');
  await expect(page.locator('.nc-card__dl')).toContainText('Jeudi 24 décembre 2026 à 19\u00a0h');
  await expect(page.locator('.nc-card__dl')).toContainText('Chez Mamie, à Annecy');
  await expect(page.locator('.nc-card__dl')).toContainText('30 €');
  await expect(page.locator('.nc-card__msg')).toHaveText('On échange les cadeaux après la bûche.');
  await expect(page.locator('.nc-booster__live')).toHaveText('Paquet ouvert\u00a0: tu offres un cadeau à Chloé.');
  await expect(page.locator('.nc-card--recipient .nc-card__title')).toBeFocused();
  await expect(page.locator('.nc-booster__cards')).not.toHaveAttribute('aria-hidden', 'true');
  expect(await opened(page)).toBe(1);
});

test('le glissé marche aussi de droite à gauche', async ({ page }) => {
  await page.goto(DEMO);
  const { y, x0, x1 } = await strip(page);
  await page.mouse.move(x1, y);
  await page.mouse.down();
  await page.mouse.move(x1 - (x1 - x0) * 0.5, y, { steps: 10 });
  // Le morceau arraché est à droite : il se soulève en tournant dans l'autre sens.
  expect(await page.locator('.nc-pack__strip--torn').evaluate((el) => el.style.transform)).toMatch(/^rotate\(-/);
  await page.mouse.move(x0, y, { steps: 10 });
  await page.mouse.up();
  await expect(booster(page)).toHaveAttribute('data-state', 'revealed', { timeout: 8000 });
  expect(await opened(page)).toBe(1);
});

test('un glissé trop court laisse le paquet fermé', async ({ page }) => {
  await page.goto(DEMO);
  const release = await mouseTear(page, 0.35);
  await expect(booster(page)).toHaveAttribute('data-state', 'tearing');
  await release();
  await expect(booster(page)).toHaveAttribute('data-state', 'closed');
  await page.waitForTimeout(500);
  await expect(booster(page)).toHaveAttribute('data-state', 'closed');
  expect(await opened(page)).toBe(0);
});

test('au doigt, le glissé déchire aussi le paquet', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile-375', 'tactile seulement');
  await page.goto(DEMO);
  await expect(page.locator('.nc-pack__tearzone')).toHaveCSS('touch-action', 'none');
  await touchTear(page);
  await expect(booster(page)).toHaveAttribute('data-state', 'revealed', { timeout: 8000 });
  expect(await opened(page)).toBe(1);
});

test('au clavier, Entrée puis Espace ouvrent le paquet ; onOpened ne part qu’une fois', async ({ page }) => {
  await page.goto(DEMO);
  await openButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(booster(page)).toHaveAttribute('data-state', 'revealed', { timeout: 8000 });
  await expect(page.locator('.nc-card--recipient .nc-card__title')).toBeFocused();

  await replayButton(page).click();
  await expect(booster(page)).toHaveAttribute('data-state', 'closed');
  await expect(openButton(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(booster(page)).toHaveAttribute('data-state', 'revealed', { timeout: 8000 });
  expect(await opened(page)).toBe(1);
});

test.describe('mouvement réduit', () => {
  test.use({ reducedMotion: 'reduce' });

  test('révélation en simple fondu, sans inclinaison ni confettis', async ({ page }) => {
    await page.goto(DEMO);
    await expect(booster(page)).toHaveAttribute('data-motion', 'reduced');
    await expect(page.locator('.nc-pack__ghost')).toHaveCSS('animation-name', 'none');

    const box = await page.locator('.nc-pack').boundingBox();
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.9);
    await page.waitForTimeout(200);
    expect(await page.locator('.nc-pack__tilt').evaluate((el) => getComputedStyle(el).transform)).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);

    const t0 = Date.now();
    await openButton(page).click();
    await page.waitForTimeout(400);
    // Pendant le fondu, les cartes ne se retournent pas.
    const turns = await page.locator('.nc-card__inner').evaluateAll((els) => els.map((el) => getComputedStyle(el).transform));
    expect(turns.every((t) => t === 'none')).toBe(true);
    await expect(booster(page)).toHaveAttribute('data-state', 'revealed', { timeout: 3000 });
    expect(Date.now() - t0).toBeLessThan(2500);
    await expect(page.locator('.nc-booster__confetti')).toHaveCount(0);
    await expect(page.locator('.nc-booster__live')).toContainText('Chloé');
  });
});

test('déjà ouvert : cartes visibles d’emblée, puis rejouer sans rappeler onOpened', async ({ page }) => {
  await page.goto(`${DEMO}?opened`);
  await expect(booster(page)).toHaveAttribute('data-state', 'revealed');
  await expect(page.locator('.nc-pack')).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Tu offres un cadeau à Chloé' })).toBeVisible();
  await expect(replayButton(page)).toBeVisible();

  await replayButton(page).click();
  await expect(booster(page)).toHaveAttribute('data-state', 'closed');
  await expect(page.locator('.nc-pack')).toBeVisible();
  await openButton(page).click();
  await expect(booster(page)).toHaveAttribute('data-state', 'revealed', { timeout: 8000 });
  expect(await opened(page)).toBe(0);
});

test('la carte vidéo s’agrandit en lecteur, avec le téléchargement', async ({ page }) => {
  await page.goto(`${DEMO}?opened`);
  const play = page.getByRole('button', { name: 'Regarder la vidéo' });
  await play.click();
  const dialog = page.getByRole('dialog', { name: 'Ta vidéo' });
  await expect(dialog).toBeVisible();

  const video = dialog.locator('video');
  await expect(video).toHaveAttribute('controls', '');
  await expect(video).toHaveAttribute('playsinline', '');
  await expect(video).toHaveAttribute('preload', 'metadata');
  await expect(video).toHaveAttribute('poster', /poster\.jpg$/);
  await expect(video).toHaveAttribute('src', /demo\.mp4$/);
  await expect.poll(() => video.evaluate((v) => v.readyState)).toBeGreaterThan(0);

  const download = dialog.getByRole('link', { name: 'Télécharger' });
  await expect(download).toHaveAttribute('href', /demo\.mp4$/);
  await expect(download).toHaveAttribute('download', 'video-noel-chloe.mp4');
  await expect(dialog.getByRole('button', { name: 'Enregistrer' })).toBeHidden(); // pas iOS

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(play).toBeFocused();
});

test('lecteur : un glissé relâché sur le fond le laisse ouvert, un clic sur le fond le ferme', async ({ page, isMobile }) => {
  test.skip(isMobile, 'plein écran sur mobile : pas de fond cliquable');
  await page.goto(`${DEMO}?opened`);
  await page.getByRole('button', { name: 'Regarder la vidéo' }).click();
  const dialog = page.getByRole('dialog', { name: 'Ta vidéo' });
  const panel = dialog.locator('.nc-player__panel');
  await expect.poll(() => panel.evaluate((el) => getComputedStyle(el).transform)).toBe('none');

  // Le clic d'un glissé part sur l'ancêtre commun (le dialog) : il ne doit pas fermer le lecteur.
  const box = await panel.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(8, 8, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(450);
  await expect(dialog).toBeVisible();

  await page.mouse.click(8, 8);
  await expect(dialog).toBeHidden();
});

test.describe('iOS', () => {
  test.use({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  });

  test('« Enregistrer » passe le fichier à la feuille de partage', async ({ page }) => {
    await page.addInitScript(() => {
      window.__shared = null;
      navigator.canShare = (data) => Boolean(data?.files?.length);
      navigator.share = async (data) => {
        const [file] = data.files;
        window.__shared = { name: file.name, type: file.type, size: file.size };
      };
    });
    await page.goto(`${DEMO}?opened`);
    await page.getByRole('button', { name: 'Regarder la vidéo' }).click();
    const save = page.getByRole('button', { name: 'Enregistrer' });
    await save.click();
    // Si le geste a expiré pendant le téléchargement, un second appui ouvre le partage.
    await expect(save).toHaveText(/Enregistrer la vidéo/);
    if (!(await page.evaluate(() => window.__shared))) await save.click();
    const shared = await page.evaluate(() => window.__shared);
    expect(shared).toMatchObject({ name: 'video-noel-chloe.mp4', type: 'video/mp4' });
    expect(shared.size).toBeGreaterThan(10_000);
  });
});

test('sans vidéo déposée : la carte l’annonce, sans lecteur', async ({ page }) => {
  await page.goto(`${DEMO}?novideo`);
  await openButton(page).click();
  await expect(booster(page)).toHaveAttribute('data-state', 'revealed', { timeout: 8000 });
  await expect(page.locator('.nc-card--video')).toContainText('Ta vidéo arrive bientôt.');
  await expect(page.getByRole('button', { name: 'Regarder la vidéo' })).toHaveCount(0);
  await expect(page.locator('dialog')).toHaveCount(0);
});

test('le son se coupe et le réglage est mémorisé', async ({ page }) => {
  await page.goto(DEMO);
  const mute = page.getByRole('button', { name: 'Couper le son' });
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Couper le son' })).toHaveAttribute('aria-pressed', 'true');
});

test('destroy() retire le module', async ({ page }) => {
  await page.goto(DEMO);
  await page.evaluate(() => window.__booster.handle.destroy());
  await expect(booster(page)).toHaveCount(0);
  await page.evaluate(() => window.__booster.handle.destroy()); // deuxième appel sans effet
});

test('captures des états clés', async ({ page }, info) => {
  const shot = (name) => page.screenshot({ path: `${SHOTS}/${info.project.name}-${name}.png` });
  await page.goto(DEMO);
  await page.waitForTimeout(300);
  await shot('1-ferme');

  const release = await mouseTear(page, 0.5);
  await page.waitForTimeout(250);
  await shot('2-mi-dechirure');
  await release();
  await page.waitForTimeout(500);

  await openButton(page).click();
  await expect(booster(page)).toHaveAttribute('data-state', 'revealed', { timeout: 8000 });
  await page.waitForTimeout(1500); // fin des confettis
  await shot('3-cartes');
  await page.locator('.nc-booster__cards').screenshot({ path: `${SHOTS}/${info.project.name}-3b-cartes-detail.png` });

  await page.getByRole('button', { name: 'Regarder la vidéo' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.waitForTimeout(700);
  await shot('4-lecteur');
});
