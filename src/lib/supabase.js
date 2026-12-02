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
