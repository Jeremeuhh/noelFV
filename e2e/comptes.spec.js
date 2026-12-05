// P1 : inscription par lien d'invitation, connexion, profil, mot de passe oublié.
import { test, expect } from '@playwright/test';
import { newRun, login, shot, PASSWORD } from './support.js';

let run, ev, bruno, chloe;
const codeFor = (testInfo) => `E2EE-TEST-CODE-2026-${testInfo.project.name}`.toUpperCase();

test.beforeAll(async ({}, testInfo) => {
  run = newRun(testInfo);
  ev = await run.event({}, codeFor(testInfo));
  bruno = await run.user('Bruno');
  chloe = await run.user('Chloé');
  await run.join(ev, bruno);
});
test.afterAll(async () => { await run?.cleanup(); });

test('accueil déconnecté : présentation et connexion', async ({ page }, testInfo) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Noël canadien');
  await expect(page.getByRole('link', { name: 'Me connecter' })).toBeVisible();
  await page.screenshot({ path: shot(`${testInfo.project.name}-01-accueil`), fullPage: true });
});

test('inscription depuis le lien d’invitation (mail simulé)', async ({ page }, testInfo) => {
  const code = codeFor(testInfo);
  let body, redirect;
  // Aucun vrai mail : la réponse de /auth/v1/signup est simulée (confirmation en attente).
  await page.route('**/auth/v1/signup**', async (route) => {
    body = route.request().postDataJSON();
    redirect = new URL(route.request().url()).searchParams.get('redirect_to');
    await route.fulfill({ json: { id: '00000000-0000-4000-a000-000000000999', email: body.email, identities: [{}], confirmation_sent_at: new Date().toISOString() } });
  });
  await page.goto(`inscription.html#invitation=${code}`);
  await expect(page.getByText(`« ${ev.title} »`)).toBeVisible();
  await expect(page.getByLabel('Code d’invitation')).toHaveValue(code);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByText('Indique ton prénom')).toBeVisible();
  await page.getByLabel('Prénom').fill('Denise');
  await page.getByLabel('Email').fill('denise@example.test');
  await page.getByLabel('Mot de passe').fill('court');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByText('au moins 8 caractères')).toBeVisible();
  await page.getByLabel('Mot de passe').fill(PASSWORD);
  await page.screenshot({ path: shot(`${testInfo.project.name}-02-inscription`), fullPage: true });
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByRole('heading', { name: 'Vérifie ta boîte mail' })).toBeVisible();
  expect(body.data).toEqual({ display_name: 'Denise', invite_code: code });
  expect(body.email).toBe('denise@example.test');
  expect(redirect).toMatch(/\/confirmation\.html$/); // le modèle du mail construit son lien dessus
});

test('lien d’invitation périmé : avertissement', async ({ page }) => {
  await page.goto('inscription.html#invitation=FAUX-CODE-0000-0000');
  await expect(page.getByText('Ce lien d’invitation n’est plus valable')).toBeVisible();
});

test('connexion : mauvais mot de passe puis succès', async ({ page }, testInfo) => {
  await page.goto('connexion.html');
  await page.getByLabel('Email').fill(bruno.email);
  await page.getByLabel('Mot de passe').fill('pas-le-bon-mdp');
  await page.getByRole('button', { name: 'Me connecter' }).click();
  await expect(page.getByText('Email ou mot de passe incorrect.')).toBeVisible();
  await login(page, bruno);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bonjour Bruno');
  await expect(page.getByRole('heading', { name: ev.title })).toBeVisible();
  await expect(page.getByText('Le tirage n’est pas encore fait')).toBeVisible();
  await page.screenshot({ path: shot(`${testInfo.project.name}-03-mes-noels`), fullPage: true });
});

test('profil : envies enregistrées en base', async ({ page }, testInfo) => {
  await login(page, bruno);
  await page.goto('profil.html');
  const wishes = page.getByLabel('Liste d’envies');
  await wishes.fill('Un pull moche et des chocolats');
  await page.getByRole('button', { name: 'Enregistrer' }).nth(1).click();
  await expect(page.getByText('Enregistré.')).toBeVisible();
  await page.screenshot({ path: shot(`${testInfo.project.name}-04-profil`), fullPage: true });
  await page.reload();
  await expect(page.getByLabel('Liste d’envies')).toHaveValue('Un pull moche et des chocolats');
});

test('page protégée : renvoi vers la connexion puis retour', async ({ page }) => {
  await page.goto('profil.html');
  await expect(page).toHaveURL(/connexion\.html\?next=profil\.html/);
  await login(page, bruno, page.url());
  await expect(page).toHaveURL(/profil\.html$/);
});

test('connecté sans Noël : rejoindre avec le lien d’invitation', async ({ page }, testInfo) => {
  await login(page, chloe);
  await expect(page.getByRole('heading', { name: 'Rejoindre un Noël' })).toBeVisible();
  await page.goto(`inscription.html#invitation=${codeFor(testInfo)}`);
  await page.getByRole('button', { name: 'Rejoindre ce Noël' }).click();
  await expect(page.getByText('tu es inscrit')).toBeVisible();
  await expect(page.getByText('l’organisateur doit encore la valider')).toBeVisible();
});

test('mot de passe oublié (mail simulé) et page admin refusée', async ({ page }) => {
  await page.route('**/auth/v1/recover**', (route) => route.fulfill({ json: {} }));
  await page.goto('mot-de-passe.html');
  await page.getByLabel('Email').fill(bruno.email);
  await page.getByRole('button', { name: 'Recevoir le lien' }).click();
  await expect(page.getByText('un lien pour changer de mot de passe vient de partir')).toBeVisible();
  await login(page, bruno);
  await page.goto('admin.html');
  await expect(page.getByRole('heading', { name: 'Réservé à l’organisateur' })).toBeVisible();
});
