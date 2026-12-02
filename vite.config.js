import { defineConfig, loadEnv } from 'vite';
import { resolve } from 'node:path';

// Une page HTML par écran : pas de routeur, et les liens des mails (confirmation, mot de passe)
// arrivent sur une vraie page dont le # reste libre pour les jetons de supabase-js.
const PAGES = ['index', 'inscription', 'connexion', 'confirmation', 'mot-de-passe', 'profil', 'admin', 'cadeau'];

const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect x='4' y='12' width='24' height='17' rx='2' fill='%23a3262a'/%3E%3Crect x='2' y='8' width='28' height='6' rx='2' fill='%23c0392b'/%3E%3Crect x='14' y='8' width='4' height='21' fill='%23e9c46a'/%3E%3C/svg%3E";

// Balises communes à toutes les pages. Le CSP n'est posé qu'au build : en dev, Vite injecte
// le CSS dans des <style>, que style-src 'self' bloquerait.
function commonHead(supabaseUrl) {
  const api = new URL(supabaseUrl).origin;
  const storage = api.replace('.supabase.co', '.storage.supabase.co'); // upload TUS direct
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    `img-src 'self' data: blob: ${api}`,
    `media-src 'self' blob: ${api}`,
    `connect-src 'self' ${api} ${storage} ${api.replace('https://', 'wss://')}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'",
  ].join('; ');
  return {
    name: 'noel-head',
    transformIndexHtml(html, ctx) {
      const meta = (attrs) => ({ tag: 'meta', attrs, injectTo: 'head' });
      // Un CSP en <meta> ne couvre que ce qui le suit : il passe juste après le charset,
      // avant les scripts et feuilles de style ajoutés par Vite.
      if (!ctx.server) {
        html = html.replace('<meta charset="utf-8">', `$&\n  <meta http-equiv="Content-Security-Policy" content="${csp}">`);
      }
      return { html, tags: [
        meta({ name: 'referrer', content: 'no-referrer' }),
        meta({ name: 'robots', content: 'noindex' }),
        meta({ name: 'theme-color', content: '#1f4d3a' }),
        { tag: 'link', attrs: { rel: 'icon', href: ICON }, injectTo: 'head' },
      ] };
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) {
    throw new Error('VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY manquent : voir .env.local (README).');
  }
  return {
    base: '/noelFV/',
    plugins: [commonHead(env.VITE_SUPABASE_URL)],
    server: { port: 5173, strictPort: true },
    preview: { port: 4173, strictPort: true },
    build: {
      outDir: 'dist',
      rolldownOptions: {
        input: Object.fromEntries(PAGES.map((p) => [p, resolve(import.meta.dirname, `${p}.html`)])),
      },
    },
  };
});
