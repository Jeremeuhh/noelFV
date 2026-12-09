// Edge Function du tirage : envoie à chaque participant validé SON tirage, c'est-à-dire le nom de la
// personne à qui il offre son cadeau, ses envies et les détails de l'échange. Un mail par personne,
// qui ne contient que sa propre paire. Tant que la date de révélation (events.reveal_at) n'est pas
// passée, le mail annonce seulement cette date, sans nom, comme la page.
//
// Appelée par l'admin depuis admin.html (supabase.functions.invoke, avec son jeton). La fonction
// vérifie le jeton, puis qu'il est admin, et lit adresses et paires avec la clé service que Supabase
// injecte dans l'environnement de la fonction (jamais côté navigateur). La réponse ne contient que
// des compteurs, les journaux ni nom ni adresse : l'organisateur ne voit pas les paires.
// Attention : le serveur SMTP (Gmail) garde une copie de chaque envoi dans « Messages envoyés » du
// compte d'envoi. Celui qui lit ce compte voit toutes les paires.
//
// Renvoyable sans refaire le tirage : les paires sont relues en base (version courante) à chaque appel.
//
// Déploiement (SMTP Gmail, mot de passe d'application ; vérification du jeton faite ici) :
//   npx supabase secrets set SMTP_HOST=… SMTP_PORT=465 SMTP_USER=… SMTP_PASS=… //     SMTP_FROM="Noël canadien <noel@domaine>" SITE_URL=https://jeremeuhh.github.io/noelFV/
//   npx supabase functions deploy notify-drawn --use-api --no-verify-jwt
// puis VITE_NOTIFY_DRAWN=on au build pour afficher le bouton. Les fonctions Supabase ne peuvent
// pas sortir sur les ports 25 et 587 : utiliser le port 465 (SMTPS).
import { createClient } from 'npm:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6';
import { renderDrawnMail } from '../_shared/mail.ts';

const env = (k: string) => Deno.env.get(k) ?? '';
const SITE_URL = env('SITE_URL').replace(/\/?$/, '/');
const ALLOWED = new Set([new URL(SITE_URL || 'http://localhost').origin, 'http://localhost:5173']);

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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, { error: 'Méthode non permise.' }, 405);
  // Qui appelle ? Le jeton est vérifié par Supabase Auth, puis le rôle admin en base.
  const service = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: auth } = await service.auth.getUser(token);
  if (!auth?.user) return json(req, { error: 'Connexion requise.' }, 401);
  const { data: me } = await service.from('profiles').select('is_admin').eq('id', auth.user.id).maybeSingle();
  if (!me?.is_admin) return json(req, { error: 'Réservé à l’organisateur.' }, 403);
  // Après l'authentification : un inconnu n'apprend rien de la configuration.
  if (!SITE_URL || !env('SMTP_HOST') || !env('SMTP_FROM')) return json(req, { error: 'SMTP non configuré.' }, 503);

  const { event_id: eventId } = await req.json().catch(() => ({}));
  if (typeof eventId !== 'string' || !UUID.test(eventId)) return json(req, { error: 'Événement invalide.' }, 400);
  const { data: ev } = await service.from('events')
    .select('id, title, status, reveal_at, draw_version, budget, event_date, place, message').eq('id', eventId).maybeSingle();
  if (!ev) return json(req, { error: 'Événement introuvable.' }, 404);
  if (ev.status !== 'drawn') return json(req, { error: 'Le tirage n’est pas encore fait.' }, 409);

  const { data: people, error } = await service.from('participants')
    .select('user_id, wishes, profiles (display_name, email)').eq('event_id', eventId).eq('approved', true);
  if (error) return json(req, { error: 'Lecture des participants impossible.' }, 500);

  // Paires du tirage courant, lues seulement une fois le tirage révélé (comme my_assignment).
  const revealed = !ev.reveal_at || new Date(ev.reveal_at) <= new Date();
  const receiverOf = new Map<string, string>();
  if (revealed) {
    const { data: pairs, error: e } = await service.from('assignments')
      .select('giver_id, receiver_id').eq('event_id', ev.id).eq('version', ev.draw_version);
    if (e) return json(req, { error: 'Lecture du tirage impossible.' }, 500);
    for (const a of pairs ?? []) receiverOf.set(a.giver_id, a.receiver_id);
  }
  // Sans types générés, l'embed est typé tableau ; à l'exécution c'est un objet (plusieurs-à-un).
  type Prof = { display_name?: string; email?: string } | null;
  const prof = (p: { profiles: unknown }) => (Array.isArray(p.profiles) ? p.profiles[0] : p.profiles) as Prof;
  const byId = new Map((people ?? []).map((p) => [p.user_id as string, p]));

  const port = Number(env('SMTP_PORT') || 465);
  const smtp = nodemailer.createTransport({
    host: env('SMTP_HOST'), port, secure: port === 465,
    auth: { user: env('SMTP_USER'), pass: env('SMTP_PASS') },
  });
  const link = `${SITE_URL}cadeau.html?e=${ev.id}#tirage`;
  const details = { budget: ev.budget, date: ev.event_date, place: ev.place, message: ev.message };

  // unassigned : validés mais absents du tirage courant (retardataires pas encore ajoutés) : pas de mail.
  let sent = 0, failed = 0, unassigned = 0;
  for (const p of people ?? []) {
    const to = prof(p)?.email;
    if (!to) { failed++; continue; }
    let receiver: { name: string; wishes: string | null } | null = null;
    if (revealed) {
      const r = byId.get(receiverOf.get(p.user_id) ?? '');
      if (!r) { unassigned++; continue; }
      receiver = { name: prof(r)?.display_name ?? '', wishes: r.wishes };
    }
    // Carte de vœux en HTML (tout texte saisi y est échappé) et version texte brut.
    const { subject, text, html } = renderDrawnMail({
      name: prof(p)?.display_name ?? '', title: ev.title, link, receiver, revealAt: ev.reveal_at, details,
    });
    try {
      await smtp.sendMail({ from: env('SMTP_FROM'), to, subject, text, html });
      sent++;
    } catch (e) {
      failed++;
      console.error('envoi en échec', (e as Error).message); // jamais l'adresse ni le nom dans les journaux
    }
  }
  return json(req, { sent, failed, unassigned });
});
