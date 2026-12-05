import { boot, render } from '../lib/layout.js';
import { sb, landing, pageUrl } from '../lib/supabase.js';
import { h, clean, status, say, busy, field, fmtDate } from '../lib/dom.js';
import { message } from '../lib/errors.js';
import { readInvite, normalizeInvite } from '../lib/invite.js';
import { scene } from '../decor/art.js';

const ctx = await boot();
let code = readInvite(landing.hash);

async function preview(c) {
  if (!c) return null;
  const { data } = await sb.rpc('invite_preview', { p_code: c });
  return data?.[0] ?? null;
}

function invitation(ev) {
  return h('p', { class: 'ok-box' }, 'Tu es invité au ', h('strong', {}, `« ${ev.event_title} »`),
    ev.event_date ? `, ${fmtDate(ev.event_date)}` : '', ev.event_place ? `, ${ev.event_place}` : '', '.');
}

let ev = await preview(code);

if (ctx.user) {
  // Déjà connecté : un clic pour rejoindre l'événement du lien.
  const out = status();
  const join = h('button', { type: 'button', class: 'btn primary', onclick: () => busy(join, 'Inscription…', async () => {
    const { error } = await sb.rpc('join_event', { p_code: code });
    if (error) return say(out, message(error), 'warn');
    location.assign('./?rejoint=1');
  }) }, 'Rejoindre ce Noël');
  render('Rejoindre un Noël', scene('inscription'),
    ev ? [invitation(ev), join, out]
      : [h('p', { class: 'lead' }, code ? 'Ce lien d’invitation n’est plus valable. Demande le nouveau lien à l’organisateur.'
        : 'Tu es déjà connecté.'), h('a', { class: 'btn', href: './' }, 'Voir mes Noëls')]);
} else {
  form();
}

function form() {
  const out = status();
  const submit = h('button', { type: 'submit', class: 'btn primary big' }, 'Créer mon compte');
  const banner = h('div', {}, ev ? invitation(ev)
    : code ? h('p', { class: 'status warn' }, 'Ce lien d’invitation n’est plus valable : vérifie le code ou demande le nouveau lien.') : null);
  const f = h('form', { class: 'card', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    const name = clean(f.prenom.value, 40);
    const email = clean(f.email.value, 254).toLowerCase();
    const password = f.password.value;
    const invite = normalizeInvite(f.invitation.value);
    if (!name) return say(out, 'Indique ton prénom : c’est lui que verra la personne qui te tire.', 'warn');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return say(out, 'Cette adresse email n’a pas l’air valide.', 'warn');
    if (password.length < 8) return say(out, 'Choisis un mot de passe d’au moins 8 caractères.', 'warn');
    busy(submit, 'Création du compte…', async () => {
      if (invite && invite !== code) { code = invite; ev = await preview(code); }
      if (invite && !ev) return say(out, 'Ce code d’invitation n’est pas reconnu (ou les inscriptions sont closes).', 'warn');
      const { data, error } = await sb.auth.signUp({
        email, password,
        options: { emailRedirectTo: pageUrl('confirmation.html'), data: { display_name: name, invite_code: invite || null } },
      });
      if (error) return say(out, message(error), 'warn');
      if (data.session) return location.assign('./'); // confirmation désactivée : déjà connecté
      sent(email);
    });
  } },
  banner,
  field('prenom', 'Prénom', { autocomplete: 'given-name', maxlength: 40, required: true }),
  field('email', 'Email', { type: 'email', autocomplete: 'email', inputmode: 'email', maxlength: 254, required: true },
    'Tu recevras un mail pour confirmer ton adresse.'),
  field('password', 'Mot de passe', { type: 'password', autocomplete: 'new-password', minlength: 8, required: true }, '8 caractères minimum.'),
  field('invitation', 'Code d’invitation', { value: code, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 40 },
    code ? '' : 'Il est dans le lien envoyé par l’organisateur.'),
  submit, out);

  render('Créer mon compte', scene('inscription'), f,
    h('p', { class: 'muted' }, 'Déjà un compte ? ', h('a', { href: `connexion.html${code ? `#invitation=${code}` : ''}` }, 'Connecte-toi')));
}

function sent(email) {
  const out = status();
  const again = h('button', { type: 'button', class: 'btn', onclick: () => busy(again, 'Envoi…', async () => {
    const { error } = await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: pageUrl('confirmation.html') } });
    say(out, error ? message(error) : 'Mail renvoyé.', error ? 'warn' : 'ok');
  }) }, 'Renvoyer le mail');
  render('Vérifie ta boîte mail',
    h('div', { class: 'card done' },
      h('p', { class: 'lead' }, 'Un lien de confirmation vient de partir à ', h('strong', {}, email), '.'),
      h('p', {}, 'Clique dessus pour activer ton compte (il reste valable 24 heures). Pense à regarder dans les indésirables.'),
      h('p', { class: 'muted' }, 'Si un compte existait déjà avec cette adresse, aucun nouveau mail ne part : connecte-toi directement.'),
      h('div', { class: 'actions' }, again, h('a', { class: 'btn', href: 'connexion.html' }, 'Me connecter')),
      out));
}
