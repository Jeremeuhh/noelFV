// Edge Function « c'est tiré » : prévient par mail chaque participant validé qu'il peut ouvrir son
// cadeau. Le mail ne contient qu'un lien vers sa page, jamais le nom de son destinataire.
//
// Appelée par l'admin depuis admin.html (supabase.functions.invoke, avec son jeton). La fonction
// vérifie le jeton, puis qu'il est admin, et lit les adresses avec la clé service que Supabase
// injecte dans l'environnement de la fonction (jamais côté navigateur).
//
// Déploiement (SMTP Gmail, mot de passe d'application ; vérification du jeton faite ici) :
//   npx supabase secrets set SMTP_HOST=… SMTP_PORT=465 SMTP_USER=… SMTP_PASS=… \
//     SMTP_FROM="Noël canadien <noel@domaine>" SITE_URL=https://jeremeuhh.github.io/noelFV/
//   npx supabase functions deploy notify-drawn --use-api --no-verify-jwt
// puis VITE_NOTIFY_DRAWN=on au build pour afficher le bouton. Les fonctions Supabase ne peuvent
// pas sortir sur les ports 25 et 587 : utiliser le port 465 (SMTPS).
import { createClient } from 'npm:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@6';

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

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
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
  const { data: ev } = await service.from('events').select('id, title, status, reveal_at').eq('id', eventId).maybeSingle();
  if (!ev) return json(req, { error: 'Événement introuvable.' }, 404);
  if (ev.status !== 'drawn') return json(req, { error: 'Le tirage n’est pas encore fait.' }, 409);

  const { data: people, error } = await service.from('participants')
    .select('profiles (display_name, email)').eq('event_id', eventId).eq('approved', true);
  if (error) return json(req, { error: 'Lecture des participants impossible.' }, 500);

  const port = Number(env('SMTP_PORT') || 465);
  const smtp = nodemailer.createTransport({
    host: env('SMTP_HOST'), port, secure: port === 465,
    auth: { user: env('SMTP_USER'), pass: env('SMTP_PASS') },
  });
  const link = `${SITE_URL}cadeau.html?e=${ev.id}`;
  const when = ev.reveal_at && new Date(ev.reveal_at) > new Date()
    ? `Tu pourras l’ouvrir à partir du ${new Date(ev.reveal_at).toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Europe/Paris' })}.`
    : 'Tu peux l’ouvrir dès maintenant.';

  let sent = 0, failed = 0;
  for (const p of people ?? []) {
    // Sans types générés, l'embed est typé tableau ; à l'exécution c'est un objet (plusieurs-à-un).
    const prof = (Array.isArray(p.profiles) ? p.profiles[0] : p.profiles) as { display_name?: string; email?: string } | null;
    const to = prof?.email;
    if (!to) { failed++; continue; }
    const name = prof?.display_name ?? '';
    const text = `Bonjour ${name},\n\nLe tirage de « ${ev.title} » est fait : ton cadeau t’attend.\n${when}\n\n${link}\n\nPersonne ne voit le tirage des autres, pas même l’organisateur.`;
    const html = `<p>Bonjour ${escape(name)},</p><p>Le tirage de « ${escape(ev.title)} » est fait : ton cadeau t’attend.<br>${escape(when)}</p>`
      + `<p><a href="${escape(link)}">Ouvrir mon cadeau</a></p><p style="color:#55625b">Personne ne voit le tirage des autres, pas même l’organisateur.</p>`;
    try {
      await smtp.sendMail({ from: env('SMTP_FROM'), to, subject: `C’est tiré : ${ev.title}`, text, html });
      sent++;
    } catch (e) {
      failed++;
      console.error('envoi en échec', (e as Error).message); // jamais l'adresse dans les journaux
    }
  }
  return json(req, { sent, failed });
});
