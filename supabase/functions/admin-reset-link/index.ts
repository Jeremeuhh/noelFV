// Edge Function « lien de réinitialisation », en dépannage : quand le mail « mot de passe oublié »
// n'arrive pas, l'organisateur crée lui-même, pour ce participant, un lien qu'il lui transmet (Snap, SMS…).
//
// Appelée depuis admin.html (supabase.functions.invoke, avec le jeton de l'admin). La fonction vérifie
// le jeton, puis profiles.is_admin, puis que le compte participe à un Noël. auth.admin.generateLink
// ({ type: 'recovery' }) n'envoie AUCUN mail : on n'en garde que le hashed_token, et le lien pointe vers
// mot-de-passe.html?token_hash=… Le jeton n'est consommé que par le JavaScript de cette page, jamais
// par l'aperçu de lien que Snapchat ou WhatsApp chargent en arrière-plan (le lien /auth/v1/verify de
// action_link, lui, serait brûlé par cet aperçu). Valable 24 h (otp_expiry), une seule fois.
//
// Déploiement (la clé service est injectée par Supabase, SITE_URL est dans les secrets) :
//   npx supabase functions deploy admin-reset-link --use-api --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) ?? '';
const SITE_URL = (env('SITE_URL') || 'https://jeremeuhh.github.io/noelFV/').replace(/\/?$/, '/');
const SITE = new URL(SITE_URL).origin;
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/; // dev et tests e2e, sur la machine de l'admin
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cors(req: Request) {
  const origin = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': origin === SITE || LOCAL.test(origin) ? origin : SITE,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, { error: 'Méthode non permise.' }, 405);

  // Qui appelle ? Le jeton est vérifié par Supabase Auth, puis le rôle admin en base.
  const service = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: auth } = await service.auth.getUser(token);
  if (!auth?.user) return json(req, { error: 'Connexion requise.' }, 401);
  const { data: me } = await service.from('profiles').select('is_admin').eq('id', auth.user.id).maybeSingle();
  if (!me?.is_admin) return json(req, { error: 'Réservé à l’organisateur.' }, 403);

  // Pour qui ? Seulement un compte inscrit à un Noël, pas n'importe quel compte du projet.
  const { user_id: userId } = await req.json().catch(() => ({}));
  if (typeof userId !== 'string' || !UUID.test(userId)) return json(req, { error: 'Participant inconnu.' }, 400);
  const { count } = await service.from('participants').select('user_id', { count: 'exact', head: true }).eq('user_id', userId);
  if (!count) return json(req, { error: 'Participant inconnu.' }, 404);
  const { data: target } = await service.auth.admin.getUserById(userId);
  const email = target?.user?.email;
  if (!email) return json(req, { error: 'Participant inconnu.' }, 404);

  const { data: link, error } = await service.auth.admin.generateLink({ type: 'recovery', email });
  const hashed = link?.properties?.hashed_token;
  if (error || !hashed) return json(req, { error: 'Le lien n’a pas pu être créé. Réessaie dans un instant.' }, 500);

  const origin = req.headers.get('origin') ?? '';
  const base = LOCAL.test(origin) ? `${origin}/noelFV/` : SITE_URL;
  return json(req, { link: `${base}mot-de-passe.html?token_hash=${encodeURIComponent(hashed)}&type=recovery` });
});
