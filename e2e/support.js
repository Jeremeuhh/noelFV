// Données de test e2e : comptes confirmés d'office (aucun mail ne part) et événements jetables,
// créés avec la clé secrète de .env.local. Ce fichier ne tourne qu'en local, jamais dans le bundle.
import { createHash, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { expect } from '@playwright/test';

try { process.loadEnvFile('.env.local'); } catch { /* variables déjà dans l'environnement */ }
const { VITE_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: secret } = process.env;
if (!url || !secret) throw new Error('e2e : VITE_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis (.env.local).');

export const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
export const PASSWORD = 'e2e-Noel-2026!';
export const shot = (name) => `${process.env.AIBOX_SCRATCH_DIR || 'test-results'}/captures/${name}.png`;

// Un lot de données par spec et par viewport, identifiable par son préfixe.
export function newRun(testInfo) {
  const tag = `e2e${Date.now().toString(36)}${testInfo.project.name.startsWith('mobile') ? 'm' : 'd'}`;
  const users = [];
  const events = [];
  return {
    tag,
    async user(name, { admin = false } = {}) {
      const email = `${tag}-${name.normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase()}@example.test`;
      const { data, error } = await db.auth.admin.createUser({
        email, password: PASSWORD, email_confirm: true, user_metadata: { display_name: name },
      });
      if (error) throw error;
      users.push(data.user.id);
      if (admin) await must(db.from('profiles').update({ is_admin: true }).eq('id', data.user.id));
      return { id: data.user.id, email, name };
    },
    async event(fields = {}, code = null) {
      const row = { title: `Noël ${tag}`, budget: 25, event_date: '2026-12-24', place: 'Chez Mamie', ...fields };
      if (code) row.invite_code_hash = createHash('sha256').update(code.trim()).digest('hex');
      const ev = await must(db.from('events').insert(row).select().single());
      events.push(ev.id);
      return ev;
    },
    // Compte créé ailleurs (par exemple une inscription simulée) : supprimé avec les autres.
    track(id) { users.push(id); },
    async join(ev, user, fields = {}) {
      await must(db.from('participants').insert({ event_id: ev.id, user_id: user.id, approved: true, ...fields }));
    },
    async cleanup() {
      for (const id of events) {
        const files = await storageTree(id);
        if (files.length) await db.storage.from('videos').remove(files);
      }
      if (events.length) await db.from('events').delete().in('id', events);
      for (const id of users) await db.auth.admin.deleteUser(id);
    },
  };
}

// Tous les fichiers sous un préfixe du bucket videos (<event>/advent/<case>/…) ; un dossier n'a pas d'id.
async function storageTree(prefix) {
  const { data } = await db.storage.from('videos').list(prefix, { limit: 1000 });
  const out = [];
  for (const f of data ?? []) {
    if (f.id) out.push(`${prefix}/${f.name}`);
    else out.push(...await storageTree(`${prefix}/${f.name}`));
  }
  return out;
}

async function must(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export async function login(page, user, path = 'connexion.html') {
  await page.goto(path);
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Me connecter' }).click();
  await expect(page.getByRole('button', { name: 'Déconnexion' })).toBeVisible();
}

// « Photos » de Noël pour les cases : une scène dessinée puis capturée par le navigateur (vrais PNG
// 640 × 480), plus parlantes qu'un pixel dans les captures. scenes : [[emoji, couleur, couleur], …].
export async function samplePhotos(browser, scenes) {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 480 } });
  const page = await ctx.newPage();
  const out = [];
  for (const [emoji, from, to] of scenes) {
    await page.setContent(`<body style="margin:0;height:100vh;display:grid;place-items:center;font-size:250px;background:radial-gradient(circle at 35% 30%,${from},${to} 75%)">${emoji}</body>`);
    out.push(await page.screenshot());
  }
  await ctx.close();
  return out;
}

// Une image PNG dans une case, comme après un dépôt depuis l'admin (Storage, puis advent_media).
export async function addPhoto(eventId, itemId, png, position = 0, size = { width: 640, height: 480 }) {
  const id = randomUUID();
  const path = `${eventId}/advent/${itemId}/${id}.png`;
  const up = await db.storage.from('videos').upload(path, png, { contentType: 'image/png' });
  if (up.error) throw up.error;
  await must(db.from('advent_media').insert({ id, item_id: itemId, event_id: eventId, kind: 'image', path, size: png.length, mime: 'image/png', position, ...size }));
  return path;
}
