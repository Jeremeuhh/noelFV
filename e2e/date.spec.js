// Date d'une case du calendrier de l'Avent, changée depuis l'en-tête de la case dans Organiser : le
// bouton de la date ouvre le formulaire (focus sur la date), la case se replace dans l'ordre et le
// message dit quand elle se débloque et si un mail partira. Une case déjà annoncée repoussée dans le
// futur redevient secrète et, après confirmation, sera annoncée de nouveau (ou sans mail) ; une case
// fermée avancée dans le passé se débloque tout de suite, après confirmation.
// Aucun mail ne part : les comptes sont en @example.test et les cases débloquées ont notify = false.
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { newRun, login, shot, db, PASSWORD } from './support.js';
import { parisToIso, whenLabel } from '../src/lib/paris.js';

test.describe.configure({ mode: 'serial' });

// Date de Paris à n jours d'aujourd'hui, au format des champs date.
const parisDay = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(Date.now() + n * 86_400_000));
const at = (n, time = '08:00') => parisToIso(parisDay(n), time);
const DAY = 86_400_000;

let run, ev, alice, bruno, soon, far, told, quiet;

test.beforeAll(async ({}, testInfo) => {
  run = newRun(testInfo);
  ev = await run.event();
  alice = await run.user('Alice', { admin: true });
  bruno = await run.user('Bruno');
  await run.join(ev, alice);
  await run.join(ev, bruno);
  const rows = [
    { message: 'Bientôt', unlock_at: at(3), notify: true },
    { message: 'Plus tard', unlock_at: at(10), notify: false },
    { message: 'Déjà annoncée', unlock_at: at(-1), notify: true, notified_at: new Date(Date.now() - DAY).toISOString() },
    { message: 'Annoncée, sans nouveau mail', unlock_at: at(-2), notify: true, notified_at: new Date(Date.now() - 2 * DAY).toISOString() },
  ];
  [soon, far, told, quiet] = await Promise.all(rows.map(async (r) =>
    (await db.from('advent_items').insert({ event_id: ev.id, ...r }).select('id').single()).data));
});
test.afterAll(async () => { await run?.cleanup(); });

const itemOf = async (id) => (await db.from('advent_items').select('unlock_at, notify, notified_at').eq('id', id).single()).data;
const order = (page) => page.locator('#bloc-advent .adv-admin__when').evaluateAll((els) => els.map((e) => e.id.slice(5)));
const calendarOf = async (user) => {
  const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  await sb.auth.signInWithPassword({ email: user.email, password: PASSWORD });
  return (await sb.rpc('advent_calendar', { p_event_id: ev.id })).data;
};

async function openAdmin(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await login(page, alice);
  await page.goto(`admin.html?e=${ev.id}`);
  await expect(page.locator('#bloc-advent').getByRole('heading', { name: 'Calendrier de l’Avent (4 cases)' })).toBeVisible();
  return errors;
}

// Ouvre le formulaire de date d'une case par son en-tête et saisit la nouvelle date.
async function pick(page, id, day, time) {
  const head = page.locator(`#when-${id}`);
  await expect(head).toHaveAccessibleName(/Changer la date/);
  await head.click();
  await expect(head).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator(`#dt-date-${id}`)).toBeFocused();
  await page.locator(`#dt-date-${id}`).fill(day);
  await page.locator(`#dt-time-${id}`).fill(time);
  await page.getByRole('button', { name: 'Enregistrer la date' }).click();
}

test('case fermée : date changée en un clic depuis l’en-tête, case replacée', async ({ page }, testInfo) => {
  const errors = await openAdmin(page);
  const card = page.locator('#bloc-advent');
  expect(await order(page)).toEqual([quiet.id, told.id, soon.id, far.id]);
  // Le titre et le petit mot restent modifiables à part.
  await expect(card.getByText('Modifier le titre ou le petit mot').first()).toBeVisible();

  const head = page.locator(`#when-${soon.id}`);
  await expect(head).toBeVisible();
  const box = await head.boundingBox();
  expect(box.height, 'cible tactile d’au moins 44 px').toBeGreaterThanOrEqual(44);
  await page.locator(`#when-${soon.id}`).click();
  await expect(page.locator(`#dt-date-${soon.id}`)).toBeFocused();
  await expect(page.locator(`#dt-date-${soon.id}`)).toHaveValue(parisDay(3));
  await expect(page.locator(`#dt-time-${soon.id}`)).toHaveValue('08:00');
  await page.locator(`#dt-cancel-${soon.id}`).click();
  await expect(page.locator(`#dt-date-${soon.id}`)).toHaveCount(0);
  await expect(head).toBeFocused();

  // Reculée de 3 à 20 jours, à 9 h 30 : pas de confirmation, la case passe après celle du 10.
  const unlock = at(20, '09:30');
  await pick(page, soon.id, parisDay(20), '09:30');
  const said = `Case déplacée au ${whenLabel(unlock)} : elle se débloquera à cette date. Les participants recevront un mail le ${whenLabel(unlock)}.`;
  await expect(card.locator('.status')).toHaveText(said);
  await expect(card.locator('.adv-admin__done')).toHaveText(said);
  expect(Date.parse((await itemOf(soon.id)).unlock_at)).toBe(Date.parse(unlock));
  expect(await order(page)).toEqual([quiet.id, told.id, far.id, soon.id]);
  await expect(page.locator(`#when-${soon.id}`)).toBeFocused();
  await expect(page.locator(`#when-${soon.id}`)).toContainText(/\d+\sdéc\.\sà\s9\sh\s30/);
  await expect(page.locator(`#notify-${soon.id}-aide`)).toHaveText(`Les participants recevront un mail le ${whenLabel(unlock)}.`);
  // Toujours fermée pour les participants.
  expect((await calendarOf(bruno)).find((c) => c.id === soon.id)).toMatchObject({ unlocked: false, message: null });

  // Pas de débordement horizontal, à 375 comme à 1280 px.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator(`#when-${far.id}`).click();
  await page.locator(`#when-form-${far.id}`).scrollIntoViewIfNeeded();
  await page.locator(`#when-form-${far.id}`).locator('xpath=..').screenshot({ path: shot(`${testInfo.project.name}-date-01-formulaire`) });
  expect(errors).toEqual([]);
});

test('case déjà annoncée repoussée : confirmation, secrète jusque-là, mail à nouveau ou coupé', async ({ page }, testInfo) => {
  const errors = await openAdmin(page);
  const card = page.locator('#bloc-advent');
  const unlock = at(15);

  // Une confirmation dit que la case redevient secrète et que le mail repartira ; Annuler ne change rien.
  await pick(page, told.id, parisDay(15), '08:00');
  const ask = page.locator(`#dt-confirm-${told.id}`);
  await expect(ask).toBeFocused();
  await expect(ask).toContainText(`repoussée au ${whenLabel(unlock)}, elle redevient secrète jusque-là. Les participants recevront à nouveau un mail le ${whenLabel(unlock)}.`);
  await ask.locator('xpath=../..').screenshot({ path: shot(`${testInfo.project.name}-date-02-confirmation`) });
  await page.locator(`#dt-back-${told.id}`).click();
  await expect(ask).toHaveCount(0);
  expect((await itemOf(told.id)).notified_at).not.toBeNull();

  await page.getByRole('button', { name: 'Enregistrer la date' }).click();
  await page.getByRole('button', { name: 'Oui, repousser et renvoyer le mail' }).click();
  await expect(card.locator('.status')).toHaveText(`Case déplacée au ${whenLabel(unlock)} : elle se débloquera à cette date. Les participants recevront à nouveau un mail le ${whenLabel(unlock)}.`);
  expect(await itemOf(told.id)).toMatchObject({ notify: true, notified_at: null });
  expect(Date.parse((await itemOf(told.id)).unlock_at)).toBe(Date.parse(unlock));
  expect(await order(page)).toEqual([quiet.id, far.id, told.id, soon.id]);
  expect((await calendarOf(bruno)).find((c) => c.id === told.id)).toMatchObject({ unlocked: false, message: null });

  // Variante : repoussée sans nouveau mail (le mail de la case est coupé).
  await pick(page, quiet.id, parisDay(12), '18:00');
  await page.getByRole('button', { name: 'Repousser sans mail' }).click();
  await expect(card.locator('.status')).toHaveText(`Case déplacée au ${whenLabel(at(12, '18:00'))} : elle se débloquera à cette date. Pas de mail pour cette case.`);
  expect(await itemOf(quiet.id)).toMatchObject({ notify: false, notified_at: null });
  await expect(page.locator(`#notify-${quiet.id}`)).not.toBeChecked();
  expect(await order(page)).toEqual([far.id, quiet.id, told.id, soon.id]);
  expect(errors).toEqual([]);
});

test('case fermée avancée dans le passé : débloquée tout de suite après confirmation', async ({ page }) => {
  const errors = await openAdmin(page);
  const card = page.locator('#bloc-advent');
  await pick(page, far.id, parisDay(-1), '07:15');
  await expect(page.locator(`#dt-confirm-${far.id}`)).toContainText('la case se débloque tout de suite pour les participants. Pas de mail pour cette case.');
  await page.getByRole('button', { name: 'Oui, la débloquer maintenant' }).click();
  await expect(card.locator('.status')).toHaveText(`Case déplacée au ${whenLabel(at(-1, '07:15'))} : elle est débloquée. Pas de mail pour cette case.`);
  expect(await order(page)).toEqual([far.id, quiet.id, told.id, soon.id]);
  await expect(card.locator('.adv-admin__item').first()).toContainText('Débloquée · ouverte par 0 participant sur 2');
  expect((await calendarOf(bruno)).find((c) => c.id === far.id)).toMatchObject({ unlocked: true, message: 'Plus tard' });
  expect(errors).toEqual([]);
});
