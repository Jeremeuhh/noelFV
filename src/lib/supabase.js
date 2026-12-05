import { createClient } from '@supabase/supabase-js';

// Lu avant que supabase-js ne nettoie l'URL : jetons et erreurs des liens reçus par mail.
export const landing = { hash: location.hash, search: location.search };

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY; // clé publique (publishable) : la RLS protège les données

// flowType implicit : le lien de confirmation marche même ouvert sur un autre appareil que
// celui de l'inscription (le flux PKCE exigerait le même navigateur).
export const sb = createClient(url, key, {
  auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

// Adresse absolue d'une page de l'appli (base Vite comprise), pour les redirections des mails.
export const pageUrl = (page = '') => new URL(`${import.meta.env.BASE_URL}${page}`, location.origin).href;

// Paramètres du fragment (#a=1&b=2), tels qu'ils étaient à l'arrivée sur la page.
export const landingParams = () => new URLSearchParams(landing.hash.replace(/^#/, ''));

// Liens des mails au format token_hash (?token_hash=…&type=email|recovery). Le jeton n'est
// consommé que par le JavaScript de la page : le lien marche dans n'importe quel navigateur
// (inscription dans Snapchat, mail ouvert dans Safari ou Gmail), et les antivirus qui ouvrent
// les liens des mails à l'avance ne le brûlent pas. Une seule vérification par chargement.
const LINK_TYPES = ['email', 'signup', 'recovery'];
let linked;
export function verifyFromLink() {
  linked ??= (async () => {
    const q = new URLSearchParams(landing.search);
    const tokenHash = q.get('token_hash');
    const type = q.get('type');
    if (!tokenHash || !LINK_TYPES.includes(type)) return null;
    history.replaceState(null, '', location.pathname + location.hash); // le jeton ne reste pas dans l'historique
    const { error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type });
    return { type, error: error ?? null };
  })();
  return linked;
}
