// Edge Function « Une nouvelle surprise t'attend » : à chaque déblocage d'une case du calendrier de
// l'Avent, un mail personnalisé à chaque participant validé (prénom, date et titre de la case, son
// petit mot, bouton vers le calendrier avec la case mise en avant). Pas de photo : la surprise reste
// sur le site.
//
// Deux façons de l'appeler (POST) :
//   - pg_cron, toutes les 5 minutes (migration 20261206130100) : en-tête x-notify-secret, égal au
//     secret NOTIFY_ADVENT_SECRET de la fonction (et à notify_advent_secret dans Vault). Corps : {}
//     (tous les Noëls) ou { event_id } (un seul : tests). Réponse : { items, sent, failed, skipped, pending }.
//   - l'organisateur, bouton « M'envoyer un aperçu » : son jeton, corps { preview: <id de la case> }.
//     L'aperçu ne part que vers son adresse et ne touche pas au suivi des envois.
//
// Idempotence : la base distribue les cases dues avec un bail (advent_notify_claim) et tient un
// journal par destinataire (advent_notify_mark) : un mail commencé n'est jamais renvoyé, une erreur
// SMTP est retentée jusqu'à 3 fois, une exécution interrompue reprend à la suivante. Les mails
// partent un par un, avec une pause, et une exécution s'arrête au bout d'une minute (la suivante
// continue) : on reste loin des limites de Gmail et du temps maximal d'une fonction.
//
// Déploiement (mêmes secrets SMTP que notify-drawn, plus le secret partagé) :
//   node scripts/notify-advent-setup.mjs        # NOTIFY_ADVENT_SECRET de .env.local -> fonction + Vault
//   npx supabase functions deploy notify-advent --use-api --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6';
import { renderAdventMail } from '../_shared/mail.ts';

const env = (k: string) => Deno.env.get(k) ?? '';
const SITE_URL = env('SITE_URL').replace(/\/?$/, '/');
const ALLOWED = new Set([new URL(SITE_URL || 'http://localhost').origin, 'http://localhost:5173']);
const PAUSE_MS = 2000;   // entre deux mails
const BUDGET_MS = 60_000; // au-delà, on rend la main : la prochaine exécution reprend

function cors(req: Request) {
  const origin = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ALLOWED.has(origin) ? origin : [...ALLOWED][0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Comparaison en temps constant (le secret ne se devine pas caractère par caractère).
function sameSecret(a: string, b: string) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0 && x.length > 0;
}

// Domaines réservés (RFC 2606, 6761) : comptes de test, jamais joignables. Inutile d'écrire à
// Gmail pour eux, et un rebond nuirait à la réputation du compte d'envoi.
const deliverable = (email: string) =>
  /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && !/\.(test|example|invalid|localhost)$/i.test(email);

type Item = { id: string; event_id: string; event_title: string; unlock_at: string; title: string | null; message: string | null };
const caseLink = (eventId: string, itemId: string) => `${SITE_URL}cadeau.html?e=${eventId}&case=${itemId}`;

function transport() {
  const port = Number(env('SMTP_PORT') || 465);
  return nodemailer.createTransport({
    host: env('SMTP_HOST'), port, secure: port === 465,
    auth: { user: env('SMTP_USER'), pass: env('SMTP_PASS') },
  });
}
const smtpReady = () => !!(SITE_URL && env('SMTP_HOST') && env('SMTP_FROM'));

// ---------- Envoi planifié ----------

// deno-lint-ignore no-explicit-any
async function runQueue(service: any, eventId: string | null) {
  const started = Date.now();
  const out = { items: 0, sent: 0, failed: 0, skipped: 0, pending: false };
  const { data: due, error } = await service.rpc('advent_notify_claim', { p_event_id: eventId });
  if (error) throw new Error(`claim : ${error.message}`);
  let smtp: ReturnType<typeof transport> | null = null;
  let first = true;
  for (const it of (due ?? []) as Item[]) {
    out.items++;
    try {
      const { data: people, error: e } = await service.rpc('advent_notify_recipients', { p_item_id: it.id });
      if (e) throw new Error(`destinataires : ${e.message}`);
      for (const p of people ?? []) {
        if (Date.now() - started > BUDGET_MS) { out.pending = true; break; }
        if (!deliverable(p.email)) {
          await service.rpc('advent_notify_mark', { p_item_id: it.id, p_user_id: p.user_id, p_status: 'skipped' });
          out.skipped++;
          continue;
        }
        // Prise en main avant l'envoi : si la suite échoue sans trace, le mail n'est pas renvoyé.
        const { data: mine } = await service.rpc('advent_notify_mark', { p_item_id: it.id, p_user_id: p.user_id, p_status: 'sending' });
        if (!mine) continue;
        if (!first) await sleep(PAUSE_MS);
        first = false;
        const mail = renderAdventMail({
          name: p.display_name ?? '', title: it.event_title, caseTitle: it.title, message: it.message,
          unlockAt: it.unlock_at, link: caseLink(it.event_id, it.id),
        });
        let status = 'sent';
        try {
          smtp ??= transport();
          await smtp.sendMail({ from: env('SMTP_FROM'), to: p.email, subject: mail.subject, text: mail.text, html: mail.html });
          out.sent++;
        } catch (err) {
          status = 'failed';
          out.failed++;
          console.error('envoi en échec', (err as Error).message); // jamais l'adresse dans les journaux
        }
        await service.rpc('advent_notify_mark', { p_item_id: it.id, p_user_id: p.user_id, p_status: status });
      }
    } catch (err) {
      console.error('case en échec', it.id, (err as Error).message);
    } finally {
      // Notifiée s'il ne reste personne, sinon rendue à la file (y compris après une erreur).
      const { error: e } = await service.rpc('advent_notify_release', { p_item_id: it.id });
      if (e) console.error('release', it.id, e.message);
    }
  }
  smtp?.close();
  return out;
}

// ---------- Aperçu pour l'organisateur ----------

// deno-lint-ignore no-explicit-any
async function preview(req: Request, service: any, itemId: unknown) {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: auth } = await service.auth.getUser(token);
  if (!auth?.user) return json(req, { error: 'Connexion requise.' }, 401);
  const { data: me } = await service.from('profiles').select('is_admin, display_name, email').eq('id', auth.user.id).maybeSingle();
  if (!me?.is_admin) return json(req, { error: 'Réservé à l’organisateur.' }, 403);
  if (!smtpReady()) return json(req, { error: 'SMTP non configuré.' }, 503);
  if (typeof itemId !== 'string' || !UUID.test(itemId)) return json(req, { error: 'Case invalide.' }, 400);
  const { data: it } = await service.from('advent_items')
    .select('id, event_id, unlock_at, title, message, events (title)').eq('id', itemId).maybeSingle();
  if (!it) return json(req, { error: 'Case introuvable.' }, 404);
  const to = me.email || auth.user.email || '';
  if (!deliverable(to)) return json(req, { error: 'Ton adresse ne peut pas recevoir de mail.' }, 422);
  const ev = (Array.isArray(it.events) ? it.events[0] : it.events) as { title?: string } | null;
  const mail = renderAdventMail({
    name: me.display_name ?? '', title: ev?.title ?? '', caseTitle: it.title, message: it.message,
    unlockAt: it.unlock_at, link: caseLink(it.event_id, it.id), preview: true,
  });
  const smtp = transport();
  try {
    await smtp.sendMail({ from: env('SMTP_FROM'), to, subject: mail.subject, text: mail.text, html: mail.html });
  } catch (err) {
    console.error('aperçu en échec', (err as Error).message);
    return json(req, { error: 'L’envoi de l’aperçu a échoué. Réessaie dans un moment.' }, 502);
  } finally {
    smtp.close();
  }
  return json(req, { sent: 1 });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, { error: 'Méthode non permise.' }, 405);
  const service = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const body = await req.json().catch(() => ({}));

  const given = req.headers.get('x-notify-secret');
  if (given === null) return preview(req, service, body?.preview);
  if (!sameSecret(given, env('NOTIFY_ADVENT_SECRET'))) return json(req, { error: 'Secret invalide.' }, 401);
  if (!smtpReady()) return json(req, { error: 'SMTP non configuré.' }, 503);
  const eventId = body?.event_id ?? null;
  if (eventId !== null && (typeof eventId !== 'string' || !UUID.test(eventId))) return json(req, { error: 'Événement invalide.' }, 400);
  try {
    const out = await runQueue(service, eventId);
    if (out.items) console.log('notify-advent', JSON.stringify(out)); // compteurs seulement
    return json(req, out);
  } catch (err) {
    console.error('notify-advent', (err as Error).message);
    return json(req, { error: 'File d’envoi illisible.' }, 500);
  }
});
