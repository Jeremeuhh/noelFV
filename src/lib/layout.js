import '../style.css';
import { GROUP } from '../config.js';
import { sb, verifyFromLink } from './supabase.js';
import { h } from './dom.js';
import { decorate } from '../decor/decor.js';

const app = document.getElementById('app');
decorate(); // avant toute attente réseau : le décor est là dès le premier rendu
const PAGES = ['index.html', 'inscription.html', 'connexion.html', 'confirmation.html', 'mot-de-passe.html', 'profil.html', 'admin.html', 'cadeau.html'];
const here = () => location.pathname.split('/').pop() || 'index.html';

export function render(title, ...content) {
  const focused = document.activeElement?.id;
  app.replaceChildren(...[
    h('p', { class: 'kicker' }, `Les ${GROUP}`),
    h('h1', { id: 'titre', tabindex: '-1' }, title),
    ...content].flat(Infinity).filter(Boolean));
  document.title = `${title} · ${GROUP}`;
  const again = focused && document.getElementById(focused);
  (again || app.querySelector('h1')).focus({ preventScroll: !!again });
}

// Après connexion, retour à la page demandée (seulement une page de l'appli, jamais une URL externe).
export function nextPage(search = location.search) {
  const next = new URLSearchParams(search).get('next') || '';
  const [page, query = ''] = next.split('?');
  return PAGES.includes(page) && page !== 'connexion.html' ? `${page}${query ? `?${query}` : ''}` : './';
}

function nav(user, profile) {
  const link = (href, label) => h('a', { href, ...(here() === href ? { 'aria-current': 'page' } : {}) }, label);
  const el = document.getElementById('nav');
  el.replaceChildren(...(user
    ? [link('index.html', 'Mes Noëls'), link('profil.html', 'Profil'),
      profile?.is_admin ? link('admin.html', 'Organiser') : null,
      h('button', { type: 'button', class: 'linkish', onclick: signOut }, 'Déconnexion')]
    : [link('connexion.html', 'Connexion')]).filter(Boolean));
}

// Navigateurs intégrés aux applis (Snapchat, Instagram, TikTok, Facebook) : la session y tient mal
// et le lien du mail de confirmation s'ouvre dans un autre navigateur. Conseil discret, sans rien bloquer.
const IN_APP = /Snapchat|Instagram|FBAN|FBAV|FB_IAB|FBIOS|TikTok|musical_ly|BytedanceWebview/i;
export const inAppBrowser = (ua = navigator.userAgent) => IN_APP.test(ua);
const IN_APP_SEEN = 'noelfv:navigateur-integre';

function inAppNotice() {
  if (!inAppBrowser() || document.querySelector('.inapp') || sessionStorage.getItem(IN_APP_SEEN)) return;
  const bar = h('p', { class: 'inapp', role: 'note' },
    'Pour rester connecté, ouvre le site dans Safari ou Chrome (••• → Ouvrir dans le navigateur). Tu devras te reconnecter avec ton email et ton mot de passe.',
    h('button', { type: 'button', class: 'linkish', 'aria-label': 'Masquer ce conseil', onclick: () => {
      sessionStorage.setItem(IN_APP_SEEN, '1');
      bar.remove();
    } }, '×'));
  app.before(bar);
}

export async function signOut() {
  await sb.auth.signOut();
  location.assign('./');
}

// Prépare une page : session, profil, navigation. Avec auth, renvoie vers la connexion si besoin ;
// avec admin, n'affiche rien d'autre qu'un refus aux non-admins (la RLS protège de toute façon).
export async function boot({ auth = false, admin = false } = {}) {
  await verifyFromLink(); // arrivée depuis un lien de mail : ouvre la session avant tout
  const { data: { session } } = await sb.auth.getSession();
  const user = session?.user ?? null;
  if ((auth || admin) && !user) {
    location.replace(`connexion.html?next=${encodeURIComponent(here() + location.search)}`);
    return new Promise(() => {}); // la page s'en va
  }
  let profile = null;
  if (user) {
    const { data } = await sb.from('profiles').select('id, display_name, email, is_admin').eq('id', user.id).maybeSingle();
    profile = data;
  }
  nav(user, profile);
  inAppNotice();
  if (admin && !profile?.is_admin) {
    render('Réservé à l’organisateur', h('p', { class: 'lead' }, 'Cette page sert à organiser le Noël. Ton compte n’y a pas accès.'),
      h('a', { class: 'btn', href: './' }, 'Retour à mes Noëls'));
    return null;
  }
  return { user, profile };
}
