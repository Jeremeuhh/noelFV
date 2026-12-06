// Test de l'Edge Function notify-advent déployée, sur le vrai projet, avec des données jetables.
//   node scripts/test-notify.mjs
// Aucun mail ne part vers un participant réel : la file est limitée au Noël de test (event_id), et
// les seuls destinataires joignables sont des alias « +noelfv-test » du compte d'envoi Gmail
// (SMTP_GMAIL_USER), qui reçoit donc 2 mails : un mail de case et un aperçu. Les autres comptes de test
// sont en @example.test, que la fonction écarte sans rien envoyer. Tout est supprimé à la fin.
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

process.loadEnvFile('.env.local');
const { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: anon, SUPABASE_SERVICE_ROLE_KEY: service, NOTIFY_ADVENT_SECRET: secret, SMTP_GMAIL_USER: box } = process.env;
for (const [k, v] of Object.entries({ VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: anon, SUPABASE_SERVICE_ROLE_KEY: service, NOTIFY_ADVENT_SECRET: secret, SMTP_GMAIL_USER: box })) {
  if (!v) throw new Error(`${k} manquant dans .env.local`);
}
const db = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
const fn = `${url}/functions/v1/notify-advent`;
const tag = `notify${Date.now().toString(36)}`;
const PASSWORD = 'e2e-Noel-2026!';
const alias = (n) => box.replace('@', `+noelfv-test-${n}@`); // boîte du compte d'envoi
const users = [];
let ev;

const must = async (q) => { const { data, error } = await q; if (error) throw error; return data; };
async function user(name, email, { admin = false, advent_mail = true } = {}) {
  const { data, error } = await db.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true, user_metadata: { display_name: name } });
  if (error) throw error;
  users.push(data.user.id);
  await must(db.from('profiles').update({ is_admin: admin, advent_mail }).eq('id', data.user.id));
  return { id: data.user.id, email };
}
async function call(body, headers = {}) {
  const res = await fetch(fn, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const queue = (body) => call(body, { 'x-notify-secret': secret });
async function tokenOf(email) {
  const c = createClient(url, anon, { auth: { persistSession: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw error;
  return data.session.access_token;
}
const ok = (label) => console.log(`✓ ${label}`);

try {
  // Accès
  assert.equal((await call({})).status, 401); ok('sans secret ni jeton : 401');
  assert.equal((await call({}, { 'x-notify-secret': 'faux' })).status, 401); ok('mauvais secret : 401');
  assert.equal((await call({ preview: '00000000-0000-4000-b000-000000000001' }, { Authorization: `Bearer ${anon}` })).status, 401); ok('aperçu sans compte : 401');

  // Rien à notifier
  ev = await must(db.from('events').insert({ title: `Noël ${tag}`, budget: 20 }).select().single());
  let r = await queue({ event_id: ev.id });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { items: 0, sent: 0, failed: 0, skipped: 0, pending: false }); ok('aucune case due : rien ne part');

  // Une case débloquée : un mail vers l'alias de test, un compte @example.test écarté, un désinscrit
  // et un non-validé ignorés ; ni la case sans mail, ni la case fermée.
  const tester = await user('Testeur', alias('case'));
  const ghost = await user('Fantôme', `${tag}-fantome@example.test`);
  const quiet = await user('Discret', alias('desinscrit'), { advent_mail: false });
  const pending = await user('Attente', alias('attente'));
  const admin = await user('Orga', alias('apercu'), { admin: true });
  await must(db.from('participants').insert([
    { event_id: ev.id, user_id: tester.id, approved: true },
    { event_id: ev.id, user_id: ghost.id, approved: true },
    { event_id: ev.id, user_id: quiet.id, approved: true },
    { event_id: ev.id, user_id: pending.id, approved: false },
  ]));
  const hour = 3600_000;
  const item = (row) => must(db.from('advent_items').insert({ event_id: ev.id, ...row }).select('id').single());
  const open = await item({ unlock_at: new Date(Date.now() - hour).toISOString(), title: 'Le sapin', message: 'Test automatique de notify-advent.\nDeuxième ligne <b>échappée</b>.' });
  const mute = await item({ unlock_at: new Date(Date.now() - 2 * hour).toISOString(), message: 'Sans mail', notify: false });
  const locked = await item({ unlock_at: new Date(Date.now() + 24 * hour).toISOString(), message: 'Pas encore' });
  r = await queue({ event_id: ev.id });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { items: 1, sent: 1, failed: 0, skipped: 1, pending: false }); ok('case débloquée : 1 mail (alias de test), 1 adresse de test écartée');
  const log = await must(db.from('advent_notifications').select('user_id, status').eq('item_id', open.id));
  assert.deepEqual(Object.fromEntries(log.map((l) => [l.user_id, l.status])), { [tester.id]: 'sent', [ghost.id]: 'skipped' });
  const items = await must(db.from('advent_items').select('id, notified_at, notify_claimed_at').eq('event_id', ev.id));
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  assert.ok(byId[open.id].notified_at && !byId[open.id].notify_claimed_at);
  assert.ok(!byId[mute.id].notified_at && !byId[locked.id].notified_at); ok('journal et suivi : case notifiée, les autres non');

  r = await queue({ event_id: ev.id });
  assert.deepEqual(r.body, { items: 0, sent: 0, failed: 0, skipped: 0, pending: false }); ok('relance : aucun doublon');

  // Aperçu : l'organisateur seul, sur une case encore fermée.
  r = await call({ preview: locked.id }, { Authorization: `Bearer ${await tokenOf(tester.email)}` });
  assert.equal(r.status, 403); ok('aperçu par un participant : 403');
  r = await call({ preview: locked.id }, { Authorization: `Bearer ${await tokenOf(admin.email)}` });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { sent: 1 }); ok('aperçu : envoyé à l’organisateur (alias de test)');
  assert.equal((await must(db.from('advent_items').select('notified_at').eq('id', locked.id).single())).notified_at, null);
  assert.equal((await must(db.from('advent_notifications').select('user_id').eq('item_id', locked.id))).length, 0); ok('aperçu : suivi des envois intact');
  console.log('notify-advent : tout est vert.');
} finally {
  if (ev) await db.from('events').delete().eq('id', ev.id);
  for (const id of users) await db.auth.admin.deleteUser(id);
}
