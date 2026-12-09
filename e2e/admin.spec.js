// P2 : page d'organisation (événement, invitations, participants, exclusions, tirage, retardataire).
import { createHash } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { newRun, login, shot, db } from './support.js';

test.describe.configure({ mode: 'serial' });

let run, ev, alice, bruno, chloe, david, emma;
const sha = (s) => createHash('sha256').update(s).digest('hex');
const pairsOf = async (version) => (await db.from('assignments').select('giver_id, receiver_id, opened_at')
  .eq('event_id', ev.id).eq('version', version)).data;

test.beforeAll(async ({}, testInfo) => {
  run = newRun(testInfo);
  ev = await run.event({}, `ADMIN-E2E-CODE-${testInfo.project.name}`.toUpperCase());
  alice = await run.user('Alice', { admin: true });
  [bruno, chloe, david, emma] = await Promise.all(['Bruno', 'Chloé', 'David', 'Emma'].map((n) => run.user(n)));
  await run.join(ev, bruno, { household: 'Martin' });
  await run.join(ev, chloe, { household: ' martin' });
  await run.join(ev, david);
  await run.join(ev, emma, { approved: false });
});
test.afterAll(async () => { await run?.cleanup(); });

const open = async (page) => {
  await login(page, alice);
  await page.goto(`admin.html?e=${ev.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Organiser');
};

test('événement : détails enregistrés', async ({ page }, testInfo) => {
  await open(page);
  await page.getByLabel('Titre', { exact: true }).fill(`${ev.title} modifié`);
  await page.getByLabel('Budget (€)').fill('30');
  await page.getByLabel('Lieu').fill('Chez Mamie, Québec');
  await page.getByLabel('Message aux participants').fill('Pulls moches obligatoires.');
  await page.getByLabel('Révélation du tirage').fill('2026-12-24T18:00');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Enregistré.$/ })).toBeVisible();
  const { data } = await db.from('events').select('title, budget, place, message, reveal_at').eq('id', ev.id).single();
  expect(data).toMatchObject({ title: `${ev.title} modifié`, budget: 30, place: 'Chez Mamie, Québec', message: 'Pulls moches obligatoires.' });
  expect(new Date(data.reveal_at).getHours()).toBe(18);
  await page.screenshot({ path: shot(`${testInfo.project.name}-admin-01-evenement`), fullPage: true });
});

test('invitations : nouveau lien et fermeture des inscriptions', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Remplacer le lien' }).click();
  const link = page.getByLabel('Lien à partager');
  await expect(link).toHaveValue(/inscription\.html#invitation=[A-Z2-9-]{19}$/);
  const first = (await link.inputValue()).split('=')[1];
  expect((await db.from('events').select('invite_code_hash').eq('id', ev.id).single()).data.invite_code_hash).toBe(sha(first));
  // Remplacer un lien existant demande une confirmation.
  await page.getByRole('button', { name: 'Nouveau lien' }).click();
  await page.getByRole('button', { name: 'Confirmer : l’ancien lien ne marchera plus' }).click();
  await expect(link).not.toHaveValue(new RegExp(`=${first}$`));
  const second = (await link.inputValue()).split('=')[1];
  expect((await db.from('events').select('invite_code_hash').eq('id', ev.id).single()).data.invite_code_hash).toBe(sha(second));
  await page.getByLabel('Inscriptions ouvertes').uncheck();
  await expect(page.getByText('Inscriptions fermées')).toBeVisible();
  expect((await db.from('events').select('invites_open').eq('id', ev.id).single()).data.invites_open).toBe(false);
  await page.getByLabel('Inscriptions ouvertes').check();
  await expect(page.getByText('Inscriptions ouvertes.')).toBeVisible();
});

test('participants : validation, foyer, admin participant et exclusion', async ({ page }, testInfo) => {
  await open(page);
  await expect(page.getByRole('heading', { name: 'En attente de validation (1)' })).toBeVisible();
  await page.getByRole('button', { name: 'Valider Emma' }).click();
  await expect(page.getByText('Emma est validé.')).toBeVisible();
  await page.getByRole('button', { name: 'Participer moi aussi' }).click();
  await expect(page.getByText('Tu participes à ce Noël.')).toBeVisible();
  await page.getByLabel('Foyer de David').fill('Durand');
  await page.getByLabel('Foyer de David').press('Tab');
  await expect(page.getByText('David : foyer « Durand ».')).toBeVisible();
  await page.getByLabel('Qui offre').selectOption({ label: 'Emma' });
  await page.getByLabel('N’offre pas à').selectOption({ label: 'Bruno' });
  await page.getByLabel('Dans les deux sens').uncheck();
  await page.getByRole('button', { name: 'Ajouter l’exclusion' }).click();
  await expect(page.getByText('Emma n’offrira pas à Bruno.')).toBeVisible();
  await expect(page.getByText('Emma n’offre pas à Bruno', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Participants (5)' })).toBeVisible();
  const { data } = await db.from('participants').select('user_id, approved, household').eq('event_id', ev.id);
  expect(data.every((p) => p.approved)).toBe(true);
  expect(data.find((p) => p.user_id === david.id).household).toBe('Durand');
  await page.screenshot({ path: shot(`${testInfo.project.name}-admin-02-participants`), fullPage: true });
});

test('tirage : enregistré, contraintes respectées, aucune paire affichée', async ({ page }, testInfo) => {
  await open(page);
  let sent;
  page.on('request', (r) => { if (r.url().includes('/rpc/admin_save_draw')) sent = r.postDataJSON(); });
  await page.getByRole('button', { name: 'Lancer le tirage' }).click();
  await expect(page.getByText('Tirage enregistré pour 5 participants.')).toBeVisible();
  await expect(page.getByText(/Tirage fait\. Chacun découvrira à qui il offre le/)).toBeVisible();
  expect(sent.p_pairs).toHaveLength(5);
  const pairs = await pairsOf(1);
  expect(pairs).toHaveLength(5);
  const arcs = pairs.map((p) => `${p.giver_id}>${p.receiver_id}`);
  for (const bad of [`${bruno.id}>${chloe.id}`, `${chloe.id}>${bruno.id}`, `${emma.id}>${bruno.id}`]) expect(arcs).not.toContain(bad);
  // Rien sur la page ne dit qui offre à qui (seule l'exclusion « n'offre pas à » est listée).
  await expect(page.locator('main')).not.toContainText(/ offre à | → /);
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(bruno.id);
  await page.screenshot({ path: shot(`${testInfo.project.name}-admin-03-tirage-fait`), fullPage: true });
});

test('retardataire inséré sans tout relancer, puis re-tirage confirmé', async ({ page }, testInfo) => {
  const fanny = await run.user('Fanny');
  await run.join(ev, fanny, { approved: false });
  const before = await pairsOf(1);
  await open(page);
  await page.getByRole('button', { name: 'Valider Fanny' }).click();
  await expect(page.getByText('Fanny est validé : ajoute-le au tirage plus bas.')).toBeVisible();
  await page.getByRole('button', { name: 'Ajouter Fanny au tirage' }).click();
  await expect(page.getByText('Fanny fait partie du tirage.')).toBeVisible();
  const after = await pairsOf(1);
  expect(after).toHaveLength(6);
  const kept = before.filter((b) => after.some((a) => a.giver_id === b.giver_id && a.receiver_id === b.receiver_id));
  expect(kept).toHaveLength(4); // un seul arc d'origine a changé

  await db.from('assignments').update({ opened_at: new Date().toISOString() })
    .eq('event_id', ev.id).eq('version', 1).eq('giver_id', bruno.id);
  await page.reload();
  await page.getByRole('button', { name: 'Relancer le tirage' }).click();
  await expect(page.getByText('1 personne a déjà découvert à qui elle offre')).toBeVisible();
  await page.screenshot({ path: shot(`${testInfo.project.name}-admin-04-confirmation-retirage`), fullPage: true });
  await page.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('button', { name: 'Relancer le tirage' })).toBeFocused();
  await page.getByRole('button', { name: 'Relancer le tirage' }).click();
  await page.getByRole('button', { name: 'Oui, relancer' }).click();
  await expect(page.getByText('Tirage enregistré pour 6 participants.')).toBeVisible();
  await expect(page.getByText('Tirage fait (2ᵉ version).', { exact: false })).toBeVisible();
  expect((await pairsOf(2)).every((p) => p.opened_at === null)).toBe(true);
  expect(await pairsOf(2)).toHaveLength(6);
});
