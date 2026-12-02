import { boot, render, nextPage } from '../lib/layout.js';
import { sb, landing, pageUrl } from '../lib/supabase.js';
import { h, clean, status, say, busy, field } from '../lib/dom.js';
import { message } from '../lib/errors.js';
import { readInvite } from '../lib/invite.js';

const ctx = await boot();
const invite = readInvite(landing.hash);
// Connexion depuis un lien d'invitation : on rejoint l'événement juste après.
const after = invite ? `inscription.html#invitation=${encodeURIComponent(invite)}` : nextPage();

if (ctx.user) location.replace(after);
else form();

function form() {
  const out = status();
  const extra = h('div');
  const submit = h('button', { type: 'submit', class: 'btn primary big' }, 'Me connecter');
  const f = h('form', { class: 'card', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    const email = clean(f.email.value, 254).toLowerCase();
    const password = f.password.value;
    if (!email || !password) return say(out, 'Indique ton email et ton mot de passe.', 'warn');
    extra.replaceChildren();
    busy(submit, 'Connexion…', async () => {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (!error) return location.assign(after);
      say(out, message(error), 'warn');
      if (error.code === 'email_not_confirmed') extra.append(resend(email));
    });
  } },
  field('email', 'Email', { type: 'email', autocomplete: 'email', inputmode: 'email', maxlength: 254, required: true }),
  field('password', 'Mot de passe', { type: 'password', autocomplete: 'current-password', required: true }),
  submit, out, extra);

  render('Connexion', f,
    h('p', {}, h('a', { href: 'mot-de-passe.html' }, 'Mot de passe oublié ?')),
    h('p', { class: 'muted' }, 'Pas encore de compte ? Il te faut le lien d’invitation envoyé par l’organisateur.'));
}

function resend(email) {
  const out = status();
  const btn = h('button', { type: 'button', class: 'btn', onclick: () => busy(btn, 'Envoi…', async () => {
    const { error } = await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: pageUrl('confirmation.html') } });
    say(out, error ? message(error) : 'Nouveau lien envoyé : regarde ta boîte mail.', error ? 'warn' : 'ok');
  }) }, 'Renvoyer le lien de confirmation');
  return h('div', {}, btn, out);
}
