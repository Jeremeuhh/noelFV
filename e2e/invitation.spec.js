// Invitation par Snapchat : lien de confirmation ouvert dans un autre navigateur (token_hash),
// lien de mot de passe créé par l'organisateur (dépannage), conseil pour les navigateurs intégrés,
// bouton « Partager », aperçu du lien (Open Graph).
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { newRun, login, shot, db, PASSWORD } from './support.js';

test.describe.configure({ mode: 'serial' });

const SITE = 'https://jeremeuhh.github.io/noelFV/';
const SNAPCHAT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/13.20.0.43 (like Safari/604.1)';
let run, ev, alice, code;

test.beforeAll(async ({}, testInfo) => {
  run = newRun(testInfo);
  code = `E2EE-SNAP-${testInfo.project.name}`.toUpperCase();
  ev = await run.event({}, code);
  alice = await run.user('Alice', { admin: true });
});
test.afterAll(async () => { await run?.cleanup(); });

test('inscription dans un navigateur, confirmation dans un autre : compte confirmé et connecté', async ({ page, browser, baseURL }, testInfo) => {
  // Aucun vrai mail : l'inscription crée le compte côté serveur (generateLink, qui n'envoie rien)
  // et garde le jeton que le modèle de mail mettrait dans le lien.
  let tokenHash;
  await page.route('**/auth/v1/signup**', async (route) => {
    const body = route.request().postDataJSON();
    const { data, error } = await db.auth.admin.generateLink({ type: 'signup', email: body.email, password: body.password, options: { data: body.data } });
    if (error) throw error;
    run.track(data.user.id);
    tokenHash = data.properties.hashed_token;
    await route.fulfill({ json: data.user });
  });
  const email = `${run.tag}-elodie@example.test`;
  await page.goto(`inscription.html#invitation=${code}`);
  await page.getByLabel('Prénom').fill('Élodie');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mot de passe').fill(PASSWORD);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByRole('heading', { name: 'Vérifie ta boîte mail' })).toBeVisible();
  expect(tokenHash).toBeTruthy();

  // Le mail s'ouvre dans un autre navigateur, vierge (pas de session, pas de code_verifier).
  const other = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  const mail = await other.newPage();
  await mail.goto(`confirmation.html?token_hash=${tokenHash}&type=email`);
  await expect(mail.getByRole('heading', { name: 'Adresse confirmée' })).toBeVisible();
  await expect(mail.getByText('Bienvenue, Élodie !')).toBeVisible();
  await expect(mail.getByRole('button', { name: 'Déconnexion' })).toBeVisible();
  expect(mail.url()).not.toContain('token_hash'); // le jeton ne reste pas dans l'historique
  await mail.screenshot({ path: shot(`${testInfo.project.name}-invitation-01-confirme-ailleurs`), fullPage: true });
  await other.close();

  const { data: { users } } = await db.auth.admin.listUsers({ perPage: 1000 });
  const created = users.find((u) => u.email === email);
  expect(created.email_confirmed_at).toBeTruthy();
  const { data: part } = await db.from('participants').select('approved').eq('event_id', ev.id).eq('user_id', created.id).single();
  expect(part.approved).toBe(false); // l'organisateur valide ensuite

  // Le même lien, rouvert : il a déjà servi.
  const third = await browser.newContext({ baseURL });
  const again = await third.newPage();
  await again.goto(`confirmation.html?token_hash=${tokenHash}&type=email`);
  await expect(again.getByText('Ce lien a expiré ou a déjà servi.')).toBeVisible();
  await third.close();
});

test('mot de passe oublié : le lien du mail marche dans un autre navigateur', async ({ browser, baseURL }) => {
  const fanny = await run.user('Fanny');
  const { data, error } = await db.auth.admin.generateLink({ type: 'recovery', email: fanny.email });
  if (error) throw error;
  const ctx = await browser.newContext({ baseURL });
  const page = await ctx.newPage();
  await page.goto(`mot-de-passe.html?token_hash=${data.properties.hashed_token}&type=recovery`);
  await expect(page.getByRole('heading', { name: 'Nouveau mot de passe' })).toBeVisible();
  await page.getByLabel('Nouveau mot de passe').fill('Nouveau-Noel-2026!');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('heading', { name: 'Mot de passe changé' })).toBeVisible();
  await ctx.close();
});

test('dépannage : l’organisateur crée un lien de mot de passe, utilisable une fois dans un autre navigateur', async ({ page, browser, baseURL }, testInfo) => {
  const gaston = await run.user('Gaston');
  await run.join(ev, gaston);
  await login(page, alice);
  await page.goto(`admin.html?e=${ev.id}`);
  await page.getByRole('button', { name: 'Lien de réinitialisation : Gaston' }).click();
  const link = await page.getByLabel('Lien à envoyer').inputValue();
  expect(link).toMatch(/\/mot-de-passe\.html\?token_hash=[^&]+&type=recovery$/);
  await expect(page.getByRole('button', { name: 'Copier le lien' }).first()).toBeVisible();
  await page.locator('.reset-box').screenshot({ path: shot(`${testInfo.project.name}-invitation-04-lien-mdp`) });

  const ctx = await browser.newContext({ baseURL });
  const other = await ctx.newPage();
  await other.goto(link);
  await other.getByLabel('Nouveau mot de passe').fill('Gaston-Noel-2026!');
  await other.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(other.getByRole('heading', { name: 'Mot de passe changé' })).toBeVisible();
  await ctx.close();

  const ctx2 = await browser.newContext({ baseURL });
  const again = await ctx2.newPage();
  await again.goto(link);
  await expect(again.getByText('Ce lien a expiré ou a déjà servi')).toBeVisible();
  await ctx2.close();
});

test('dépannage : la fonction refuse un participant et un visiteur sans compte', async ({ request }) => {
  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: anon } = process.env;
  const hugo = await run.user('Hugo');
  await run.join(ev, hugo);
  const visitor = createClient(url, anon, { auth: { persistSession: false } });
  const { data: { session } } = await visitor.auth.signInWithPassword({ email: hugo.email, password: PASSWORD });
  const call = (token) => request.post(`${url}/functions/v1/admin-reset-link`, {
    headers: { apikey: anon, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    data: { user_id: hugo.id },
  });
  const asHugo = await call(session.access_token);
  expect(asHugo.status()).toBe(403);
  expect((await asHugo.json()).link).toBeUndefined();
  expect((await call(null)).status()).toBe(401);
});

test.describe('navigateur intégré (Snapchat)', () => {
  test.use({ userAgent: SNAPCHAT });

  test('conseil discret, qui ne bloque pas l’inscription et se masque', async ({ page }, testInfo) => {
    await page.goto(`inscription.html#invitation=${code}`);
    const tip = page.getByRole('note');
    await expect(tip).toHaveText(/Pour rester connecté, ouvre le site dans Safari ou Chrome \(••• → Ouvrir dans le navigateur\)\./);
    await expect(page.getByRole('button', { name: 'Créer mon compte' })).toBeEnabled();
    await expect(page.getByLabel('Prénom')).toBeEditable();
    await page.screenshot({ path: shot(`${testInfo.project.name}-invitation-02-snapchat`), fullPage: true });
    await tip.getByRole('button', { name: 'Masquer ce conseil' }).click();
    await expect(page.getByRole('note')).toHaveCount(0);
    await page.reload();
    await expect(page.getByLabel('Prénom')).toBeVisible();
    await expect(page.getByRole('note')).toHaveCount(0); // masqué pour la session
  });
});

test('navigateur classique : pas de conseil', async ({ page }) => {
  await page.goto(`inscription.html#invitation=${code}`);
  await expect(page.getByLabel('Prénom')).toBeVisible();
  await expect(page.getByRole('note')).toHaveCount(0);
});

test('Organiser : « Partager » ouvre la feuille de partage avec le texte prêt', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    window.__partages = [];
    navigator.share = async (d) => { window.__partages.push(d); };
  });
  await login(page, alice);
  await page.goto(`admin.html?e=${ev.id}`);
  await page.getByRole('button', { name: 'Remplacer le lien' }).click();
  const link = await page.getByLabel('Lien à partager').inputValue();
  expect(link).toMatch(/inscription\.html#invitation=/);
  await page.getByRole('button', { name: 'Partager' }).click();
  await expect.poll(() => page.evaluate(() => window.__partages)).toEqual([{ text: `🎄 Inscris-toi à notre Noël canadien : ${link}` }]);
  await page.locator('section[aria-labelledby="t-invite"]').screenshot({ path: shot(`${testInfo.project.name}-invitation-03-partager`) });
});

test('aperçu du lien : balises Open Graph et Twitter, image 1200×630', async ({ page, request }) => {
  for (const [path, url] of [['./', SITE], ['inscription.html', `${SITE}inscription.html`]]) {
    await page.goto(path);
    const meta = (sel) => page.locator(`meta[${sel}]`).getAttribute('content');
    expect(await meta('property="og:url"')).toBe(url);
    expect(await meta('property="og:image"')).toBe(`${SITE}og-image.png`);
    expect(await meta('name="twitter:card"')).toBe('summary_large_image');
    expect(await meta('name="twitter:image"')).toBe(`${SITE}og-image.png`);
    expect(await meta('property="og:title"')).toContain('Noël canadien');
    expect((await meta('property="og:description"')).length).toBeGreaterThan(40);
  }
  const img = await request.get('og-image.png');
  expect(img.status()).toBe(200);
  expect(img.headers()['content-type']).toContain('image/png');
  const png = await img.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
});
