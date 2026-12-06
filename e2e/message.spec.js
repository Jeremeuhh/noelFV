// Petit mot par case et mail « Une nouvelle surprise t'attend ». L'organisateur écrit le mot (texte
// brut, retours à la ligne), coupe ou remet le mail de la case et demande un aperçu (intercepté : aucun
// mail ne part) ; un participant ne lit pas le mot d'une case fermée, arrive sur la bonne case par le
// lien du mail, retrouve le mot à l'ouverture au-dessus de la galerie, et règle ses mails dans Profil.
// Les cases de test débloquées ont notify = false : la tâche pg_cron ne les prend pas.
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { newRun, login, shot, db, PASSWORD, samplePhotos, addPhoto } from './support.js';

test.describe.configure({ mode: 'serial' });

const WORDS = 'Ce matin, on a sorti les boules du grenier.\nLa plus vieille date de 1974 !\n\n<b>Bisous</b> & à ce soir';
const SECRET = 'Le mot de Noël, gardé secret jusqu’au 24.';
const ONLY_WORDS = 'Pas de photo aujourd’hui : rendez-vous au salon à 18 h.';
// Date de Paris à n jours d'aujourd'hui, au format des champs date.
const parisDay = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date(Date.now() + n * 86_400_000));

let run, ev, alice, bruno, open, later, photos;

test.beforeAll(async ({ browser }, testInfo) => {
  photos = await samplePhotos(browser, [['🎄', '#f7dc9b', '#8f2a1f'], ['⛄', '#e8f1f5', '#2f5d73']]);
  run = newRun(testInfo);
  ev = await run.event();
  alice = await run.user('Alice', { admin: true });
  bruno = await run.user('Bruno');
  await run.join(ev, alice);
  await run.join(ev, bruno);
});
test.afterAll(async () => { await run?.cleanup(); });

const watch = (page) => {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || /Content Security Policy/i.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
};
const settle = (page) => page.evaluate(() => Promise.all(document.getAnimations()
  .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
const itemOf = async (id) => (await db.from('advent_items').select('title, message, notify, notified_at').eq('id', id).single()).data;

test('organisateur : petit mot saisi puis modifié, mail coupé ou remis, aperçu', async ({ page }, testInfo) => {
  const errors = watch(page);
  // Aperçu intercepté : la fonction n'est pas appelée, aucun mail ne part.
  const previews = [];
  await page.route('**/functions/v1/notify-advent', async (route) => {
    const req = route.request();
    const cors = {
      'access-control-allow-origin': req.headers().origin ?? '*',
      'access-control-allow-headers': req.headers()['access-control-request-headers'] ?? 'authorization, x-client-info, apikey, content-type',
      'access-control-allow-methods': 'POST, OPTIONS',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    previews.push({ body: req.postDataJSON(), auth: Boolean(req.headers().authorization) });
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: '{"sent":1}' });
  });
  await login(page, alice);
  await page.goto(`admin.html?e=${ev.id}`);
  const card = page.locator('#bloc-advent');
  await expect(card.getByRole('heading', { name: 'Calendrier de l’Avent (0 case)' })).toBeVisible();

  // Case d'hier, sans mail (notify coupé avant l'ajout), avec un premier jet du mot.
  await expect(page.locator('#adv-notify')).toBeChecked();
  await page.locator('#adv-date').fill(parisDay(-1));
  await page.locator('#adv-time').fill('08:00');
  await page.locator('#adv-title').fill('Les boules du grenier');
  await page.locator('#adv-message').fill('Premier jet');
  await page.locator('#adv-notify').uncheck();
  await page.getByRole('button', { name: 'Ajouter la case' }).click();
  await expect(card).toContainText('ajoutée : dépose-y des photos et des vidéos.');

  // Case lointaine : mail activé par défaut.
  await card.getByText('Nouvelle case').click();
  await page.locator('#adv-date').fill('2099-12-24');
  await page.locator('#adv-time').fill('18:30');
  await page.locator('#adv-message').fill(SECRET);
  await page.getByRole('button', { name: 'Ajouter la case' }).click();
  await expect(card.getByRole('heading', { name: 'Calendrier de l’Avent (2 cases)' })).toBeVisible();
  [open, later] = (await db.from('advent_items').select('id').eq('event_id', ev.id).order('unlock_at')).data;
  expect(await itemOf(open.id)).toMatchObject({ title: 'Les boules du grenier', message: 'Premier jet', notify: false, notified_at: null });
  expect(await itemOf(later.id)).toMatchObject({ title: null, message: SECRET, notify: true });

  // Interrupteur de la case lointaine : enregistré tout de suite, dans un sens puis dans l'autre.
  const sw = page.locator(`#notify-${later.id}`);
  await expect(sw).toBeChecked();
  await expect(page.locator(`#notify-${later.id}-aide`)).toHaveText(/Les participants recevront un mail le \S+ 24 décembre à 18\sh\s30\./);
  await sw.uncheck();
  await expect(card).toContainText('Pas de mail pour la case du');
  await expect.poll(async () => (await itemOf(later.id)).notify).toBe(false);
  await expect(page.locator(`#notify-${later.id}-aide`)).toHaveText('Pas de mail pour cette case.');
  await page.locator(`#notify-${later.id}`).check();
  await expect(card).toContainText('Mail activé pour la case du');
  await expect.poll(async () => (await itemOf(later.id)).notify).toBe(true);

  // Le mot de la case d'hier, réécrit sur plusieurs lignes, avec du faux HTML.
  const first = card.locator('.adv-admin__item').first();
  await expect(first.locator('.adv-admin__msg')).toHaveText('Premier jet');
  await expect(page.locator(`#notify-${open.id}-aide`)).toHaveText('Pas de mail pour cette case.');
  await first.getByText('Modifier la date, le titre ou le petit mot').click();
  await expect(page.locator(`#ed-message-${open.id}`)).toHaveValue('Premier jet');
  await page.locator(`#ed-message-${open.id}`).fill(`  ${WORDS.replace(/\n/g, '\r\n')}\n  `);
  await first.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(card).toContainText('Case enregistrée : elle se débloque le');
  expect((await itemOf(open.id)).message).toBe(WORDS);
  const msg = card.locator('.adv-admin__item').first().locator('.adv-admin__msg');
  expect(await msg.innerText()).toBe(WORDS);
  await expect(msg.locator('b')).toHaveCount(0);

  // Aperçu : la requête porte la case et le jeton de l'organisateur, le retour cite son adresse.
  await page.locator(`#apercu-${open.id}`).click();
  await expect(card).toContainText(`envoyé à ${alice.email}.`);
  expect(previews).toEqual([{ body: { preview: open.id }, auth: true }]);

  await settle(page);
  await card.locator('.adv-admin__item').first().locator('xpath=..').screenshot({ path: shot(`${testInfo.project.name}-message-01-admin`) });
  expect(errors, 'aucune erreur ni violation CSP').toEqual([]);
});

test('participant : mot secret avant la date, lien du mail, mot au-dessus de la galerie', async ({ page }, testInfo) => {
  // Deux photos pour la case d'hier, et une case d'avant-hier qui n'a qu'un mot.
  const path = await addPhoto(ev.id, open.id, photos[0], 0);
  await addPhoto(ev.id, open.id, photos[1], 1);
  const { data: words } = await db.from('advent_items')
    .insert({ event_id: ev.id, unlock_at: new Date(Date.now() - 2 * 86_400_000).toISOString(), message: ONLY_WORDS, notify: false }).select('id').single();

  // Par l'API : la case fermée ne livre pas son mot, la case ouverte le livre tel quel.
  const asBruno = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  await asBruno.auth.signInWithPassword({ email: bruno.email, password: PASSWORD });
  const { data: cal } = await asBruno.rpc('advent_calendar', { p_event_id: ev.id });
  expect(cal.find((c) => c.id === later.id)).toMatchObject({ unlocked: false, message: null });
  expect(cal.find((c) => c.id === open.id)).toMatchObject({ unlocked: true, message: WORDS, media: [{ kind: 'image', path }, { kind: 'image' }] });
  expect(JSON.stringify(cal)).not.toContain('gardé secret');
  expect((await asBruno.from('advent_items').select('message').eq('id', later.id)).data ?? []).toEqual([]);

  const errors = watch(page);
  await login(page, bruno);
  // Lien du mail vers la case fermée : la même réponse qu'au toucher, et rien du mot dans la page.
  await page.goto(`cadeau.html?e=${ev.id}&case=${later.id}`);
  await expect(page.locator('.adv-note')).toHaveText(/Patience : cette case s’ouvre le \S+ 24 décembre à 18\sh\s30\./);
  expect(await page.content()).not.toContain('gardé secret');

  // Lien du mail vers la case d'hier : mise en avant, focus, et l'invitation à l'ouvrir.
  await page.goto(`cadeau.html?e=${ev.id}&case=${open.id}`);
  const spot = page.locator('.adv-cell--spot');
  await expect(spot).toHaveAttribute('data-item', open.id);
  await expect(spot).toBeFocused();
  await expect(page.locator('.adv-cell--spot')).toHaveCount(1);
  await expect(page.locator('.adv-note')).toHaveText(/^Ta surprise du .+ t’attend : touche le paquet pour l’ouvrir\.$/);
  await settle(page);
  await page.screenshot({ path: shot(`${testInfo.project.name}-message-02-lien-du-mail`) });

  // Ouverture : le mot, texte brut avec ses retours à la ligne, puis la galerie en dessous.
  await spot.click();
  const stage = page.locator('dialog.adv-stage');
  await expect(stage.getByRole('heading', { name: 'Les boules du grenier' })).toBeFocused({ timeout: 15_000 });
  const letter = stage.locator('.adv-letter');
  await expect(letter.locator('figcaption')).toHaveText('Un petit mot glissé dans la case');
  expect(await letter.locator('.adv-letter__text').innerText()).toBe(WORDS);
  await expect(letter.locator('b')).toHaveCount(0);
  await expect(stage.locator('.adv-thumb')).toHaveCount(2);
  await expect(stage).not.toContainText(/null|\[object/);
  const [a, g] = [await letter.boundingBox(), await stage.locator('.adv-gallery').boundingBox()];
  expect(a.y + a.height).toBeLessThanOrEqual(g.y);
  await expect.poll(async () => (await db.from('advent_openings').select('user_id').eq('item_id', open.id)).data.length).toBe(1);
  await settle(page);
  await page.screenshot({ path: shot(`${testInfo.project.name}-message-03-ouverture`) });
  await stage.locator('.adv-stage__close').click();

  // Une case qui n'a qu'un mot : elle s'ouvre aussi, sans galerie.
  const only = page.locator(`[data-item="${words.id}"]`);
  await expect(only).toHaveClass(/adv-cell--ready/);
  await only.click();
  await expect(stage.locator('.adv-letter__text')).toHaveText(ONLY_WORDS, { timeout: 15_000 });
  await expect(stage.locator('.adv-gallery, .adv-stage__hint')).toHaveCount(0);
  await expect(stage).not.toContainText(/null|\[object/);
  await stage.locator('.adv-stage__close').click();
  await expect(only).toHaveClass(/adv-cell--opened/);
  await expect(only.locator('.adv-cell__hint')).toHaveText('Un petit mot');
  expect(errors, 'aucune erreur ni violation CSP').toEqual([]);
});

test('profil : un mail à chaque nouvelle case, coché par défaut, décochable', async ({ page }, testInfo) => {
  const errors = watch(page);
  const pref = async () => (await db.from('profiles').select('advent_mail').eq('id', bruno.id).single()).data.advent_mail;
  await login(page, bruno);
  await page.goto('profil.html');
  const box = page.getByRole('checkbox', { name: 'Recevoir un mail à chaque nouvelle case' });
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect(page.getByText('Enregistré : plus de mail pour les nouvelles cases.')).toBeVisible();
  await expect.poll(pref).toBe(false);
  await page.reload();
  await expect(box).not.toBeChecked();
  await box.check();
  await expect(page.getByText('Enregistré : tu recevras un mail à chaque nouvelle case.')).toBeVisible();
  await expect.poll(pref).toBe(true);
  await settle(page);
  await page.locator('section[aria-labelledby="mails-titre"]').screenshot({ path: shot(`${testInfo.project.name}-message-04-profil`) });
  expect(errors, 'aucune erreur ni violation CSP').toEqual([]);
});
