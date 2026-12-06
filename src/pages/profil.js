import { boot, render, signOut } from '../lib/layout.js';
import { sb } from '../lib/supabase.js';
import { h, clean, status, say, busy, field } from '../lib/dom.js';
import { message } from '../lib/errors.js';

const ctx = await boot({ auth: true });
const { data: rows } = await sb.from('participants')
  .select('event_id, household, wishes, approved, events (title, status)')
  .eq('user_id', ctx.user.id);

// Petit formulaire « un champ + Enregistrer » qui reste sur la page.
function saveForm(id, title, input, onSave, hint) {
  const out = status();
  const btn = h('button', { type: 'submit', class: 'btn' }, 'Enregistrer');
  const f = h('form', { class: 'card', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    busy(btn, 'Enregistrement…', async () => {
      const err = await onSave(f[id].value);
      say(out, err || 'Enregistré.', err ? 'warn' : 'ok');
    });
  } }, h('h2', {}, title), hint ? h('p', { class: 'hint' }, hint) : null, input, btn, out);
  return f;
}

const nameForm = saveForm('prenom', 'Ton prénom',
  field('prenom', 'Prénom', { value: ctx.profile?.display_name ?? '', autocomplete: 'given-name', maxlength: 40 }),
  async (v) => {
    const name = clean(v, 40);
    if (!name) return 'Le prénom ne peut pas être vide.';
    const { error } = await sb.from('profiles').update({ display_name: name }).eq('id', ctx.user.id);
    return error ? message(error) : '';
  }, 'C’est le prénom que verra la personne qui te tire au sort.');

const wishForms = (rows ?? []).filter((p) => p.events).map((p) => {
  const id = `envies-${p.event_id}`;
  return saveForm(id, `Tes envies · ${p.events.title}`,
    field(id, 'Liste d’envies', { tag: 'textarea', rows: 5, maxlength: 1000, value: p.wishes ?? '' },
      'Idées de cadeaux, tailles, ce que tu n’aimes pas… La personne qui te tire la verra.'),
    async (v) => {
      const { error } = await sb.from('participants').update({ wishes: clean(v, 1000) || null })
        .eq('event_id', p.event_id).eq('user_id', ctx.user.id);
      return error ? message(error) : '';
    },
    [p.household ? `Foyer : ${p.household}.` : '', p.approved ? '' : 'Inscription en attente de validation.'].filter(Boolean).join(' '));
});

// Mails du calendrier de l'Avent : enregistré dès qu'on coche ou décoche (lien en bas de ces mails).
const { data: me } = await sb.from('profiles').select('advent_mail').eq('id', ctx.user.id).maybeSingle();
const mailOut = status();
const mailBox = h('input', { type: 'checkbox', id: 'advent-mail', checked: me?.advent_mail !== false, 'aria-describedby': 'advent-mail-aide',
  onchange: () => {
    const on = mailBox.checked;
    busy(mailBox, '', async () => {
      const { error } = await sb.from('profiles').update({ advent_mail: on }).eq('id', ctx.user.id);
      if (error) mailBox.checked = !on;
      say(mailOut, error ? message(error) : on ? 'Enregistré : tu recevras un mail à chaque nouvelle case.' : 'Enregistré : plus de mail pour les nouvelles cases.', error ? 'warn' : 'ok');
    });
  } });
const mailCard = h('section', { class: 'card', 'aria-labelledby': 'mails-titre' },
  h('h2', { id: 'mails-titre' }, 'Mails'),
  h('label', { class: 'check' }, mailBox, 'Recevoir un mail à chaque nouvelle case'),
  h('p', { class: 'hint', id: 'advent-mail-aide' }, 'Quand une case du calendrier de l’Avent se débloque, un mail te prévient qu’une nouvelle surprise t’attend.'),
  mailOut);

const passForm = saveForm('password', 'Mot de passe',
  field('password', 'Nouveau mot de passe', { type: 'password', autocomplete: 'new-password', minlength: 8 }, '8 caractères minimum.'),
  async (v) => {
    if (v.length < 8) return 'Choisis un mot de passe d’au moins 8 caractères.';
    const { error } = await sb.auth.updateUser({ password: v });
    return error ? message(error) : '';
  });

render('Mon profil',
  h('p', { class: 'muted' }, `Connecté avec ${ctx.user.email}.`),
  nameForm,
  wishForms.length ? wishForms : h('p', { class: 'card' }, 'Tu n’es inscrit à aucun Noël pour l’instant.'),
  mailCard,
  passForm,
  h('button', { type: 'button', class: 'btn danger', onclick: signOut }, 'Me déconnecter'));
