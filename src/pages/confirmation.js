// Arrivée depuis le lien de confirmation du mail : ?token_hash=… (vérifié par boot, dans n'importe
// quel navigateur), ou l'ancien format #access_token=… que supabase-js lit seul.
import { boot, render } from '../lib/layout.js';
import { sb, landingParams, pageUrl, verifyFromLink } from '../lib/supabase.js';
import { h, clean, status, say, busy, field } from '../lib/dom.js';
import { message } from '../lib/errors.js';

const params = landingParams();
const ctx = await boot();
const link = await verifyFromLink();

if (ctx.user) {
  render('Adresse confirmée',
    h('div', { class: 'card done' },
      h('p', { class: 'lead' }, `Bienvenue, ${ctx.profile?.display_name ?? ''} ! Ton compte est actif et tu es connecté.`),
      h('p', {}, 'Pense à remplir ta liste d’envies : elle aidera la personne qui te tirera au sort.'),
      h('div', { class: 'actions' },
        h('a', { class: 'btn primary', href: 'profil.html' }, 'Remplir mes envies'),
        h('a', { class: 'btn', href: './' }, 'Voir mes Noëls'))));
} else if (params.get('error') || link?.error) {
  const expired = params.get('error_code') === 'otp_expired' || link?.error?.code === 'otp_expired';
  const out = status();
  const submit = h('button', { type: 'submit', class: 'btn primary' }, 'Recevoir un nouveau lien');
  const f = h('form', { class: 'card', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    const email = clean(f.email.value, 254).toLowerCase();
    if (!email) return say(out, 'Indique ton email.', 'warn');
    busy(submit, 'Envoi…', async () => {
      const { error } = await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: pageUrl('confirmation.html') } });
      say(out, error ? message(error) : 'Nouveau lien envoyé : regarde ta boîte mail.', error ? 'warn' : 'ok');
    });
  } },
  h('p', {}, expired ? 'Ce lien a expiré ou a déjà servi.' : 'Ce lien de confirmation ne marche pas.',
    ' Si ton compte est déjà confirmé, connecte-toi simplement.'),
  field('email', 'Email', { type: 'email', autocomplete: 'email', maxlength: 254 }),
  submit, out);
  render('Lien de confirmation', f, h('a', { class: 'btn', href: 'connexion.html' }, 'Me connecter'));
} else {
  render('Confirmation', h('p', { class: 'lead' }, 'Si tu viens de confirmer ton adresse, connecte-toi pour continuer.'),
    h('a', { class: 'btn primary', href: 'connexion.html' }, 'Me connecter'));
}
