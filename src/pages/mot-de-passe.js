// Deux étapes sur la même page : demander le lien, puis (arrivée depuis le mail) choisir le nouveau mot de passe.
// Le lien du mail (?token_hash=…&type=recovery) est vérifié par boot, dans n'importe quel navigateur ;
// l'organisateur peut aussi en créer un en dépannage (Organiser › Participants).
import { boot, render } from '../lib/layout.js';
import { sb, landingParams, pageUrl, verifyFromLink } from '../lib/supabase.js';
import { h, clean, status, say, busy, field } from '../lib/dom.js';
import { message } from '../lib/errors.js';

const params = landingParams();
const ctx = await boot();
const link = await verifyFromLink();
const recovery = params.get('type') === 'recovery' || (link?.type === 'recovery' && !link.error);

if (recovery && ctx.user) resetForm();
else requestForm(params.get('error') || link?.error ? 'Ce lien a expiré ou a déjà servi : demande-en un nouveau.' : '');

function requestForm(notice) {
  const out = status(notice, notice ? 'warn' : '');
  const submit = h('button', { type: 'submit', class: 'btn primary' }, 'Recevoir le lien');
  const f = h('form', { class: 'card', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    const email = clean(f.email.value, 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return say(out, 'Cette adresse email n’a pas l’air valide.', 'warn');
    busy(submit, 'Envoi…', async () => {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: pageUrl('mot-de-passe.html') });
      if (error) return say(out, message(error), 'warn');
      say(out, 'Si un compte existe avec cette adresse, un lien pour changer de mot de passe vient de partir.', 'ok');
    });
  } },
  h('p', {}, 'Indique ton email : tu recevras un lien pour choisir un nouveau mot de passe.'),
  field('email', 'Email', { type: 'email', autocomplete: 'email', inputmode: 'email', maxlength: 254, value: ctx.user?.email ?? '' }),
  submit, out,
  h('p', { class: 'muted' }, 'Pas de mail au bout de quelques minutes, même dans les indésirables ? Demande un lien à l’organisateur.'));
  render('Mot de passe oublié', f, h('p', {}, h('a', { href: 'connexion.html' }, 'Retour à la connexion')));
}

function resetForm() {
  const out = status();
  const submit = h('button', { type: 'submit', class: 'btn primary' }, 'Enregistrer');
  const f = h('form', { class: 'card', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    const password = f.password.value;
    if (password.length < 8) return say(out, 'Choisis un mot de passe d’au moins 8 caractères.', 'warn');
    busy(submit, 'Enregistrement…', async () => {
      const { error } = await sb.auth.updateUser({ password });
      if (error) return say(out, message(error), 'warn');
      render('Mot de passe changé', h('p', { class: 'ok-box' }, 'C’est noté. Tu es connecté.'), h('a', { class: 'btn primary', href: './' }, 'Voir mes Noëls'));
    });
  } },
  field('password', 'Nouveau mot de passe', { type: 'password', autocomplete: 'new-password', minlength: 8 }, '8 caractères minimum.'),
  submit, out);
  render('Nouveau mot de passe', f);
}
