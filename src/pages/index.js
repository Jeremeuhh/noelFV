import { boot, render } from '../lib/layout.js';
import { GROUP } from '../config.js';
import { sb, landing } from '../lib/supabase.js';
import { h, status, say, busy, field, fmtDate, eventInfo, revealed } from '../lib/dom.js';
import { message } from '../lib/errors.js';
import { readInvite, normalizeInvite } from '../lib/invite.js';
import { scene, artEl, emptyArt } from '../decor/art.js';

// Un lien d'invitation partagé vers l'accueil mène à l'inscription.
const invite = readInvite(landing.hash);
if (invite) location.replace(`inscription.html#invitation=${encodeURIComponent(invite)}`);

const ctx = await boot();
if (!ctx.user) welcome();
else await mine();

function welcome() {
  render(`Le Noël canadien des ${GROUP}`,
    scene('accueil'),
    h('p', { class: 'lead' }, 'Chacun tire au sort quelqu’un et lui offre un cadeau. Personne ne voit le tirage des autres, pas même celui qui l’organise.'),
    h('a', { class: 'btn primary', href: 'connexion.html' }, 'Me connecter'),
    h('p', { class: 'muted' }, 'Pas encore de compte ? Ouvre le lien d’invitation reçu de l’organisateur.'),
    h('ol', { class: 'steps' },
      h('li', {}, h('strong', {}, 'Tu crées ton compte'), ' avec le lien d’invitation envoyé par l’organisateur.'),
      h('li', {}, h('strong', {}, 'Tu notes tes envies'), ' pour aider la personne qui te tirera.'),
      h('li', {}, h('strong', {}, 'En décembre'), ', ton calendrier de l’Avent débloque des vidéos et des photos, case après case. Après le tirage, tu découvres à qui tu offres ton cadeau, avec ses envies.')));

}

function stateOf(p) {
  const ev = p.events;
  if (!p.approved) return [h('p', { class: 'muted' }, 'Inscription reçue : l’organisateur doit encore la valider.')];
  const advent = h('a', { class: 'btn', href: `cadeau.html?e=${ev.id}` }, 'Calendrier de l’Avent');
  if (ev.status !== 'drawn') {
    return [h('p', {}, 'Le tirage n’est pas encore fait. En attendant, note tes envies et ouvre les cases du calendrier.'),
      h('div', { class: 'actions' }, h('a', { class: 'btn', href: 'profil.html' }, p.wishes ? 'Modifier mes envies' : 'Noter mes envies'), advent)];
  }
  if (!revealed(ev)) return [h('p', {}, `Le tirage est fait ! Tu découvriras à qui tu offres ton cadeau le ${fmtDate(ev.reveal_at)}.`), advent];
  return [h('a', { class: 'btn primary gift-cta', href: `cadeau.html?e=${ev.id}` }, artEl('gift', 'g-gold'), 'Voir à qui j’offre')];
}

async function mine() {
  const { data, error } = await sb.from('participants')
    .select('approved, wishes, events (id, title, budget, event_date, place, message, status, reveal_at)')
    .eq('user_id', ctx.user.id);
  const rows = (data ?? []).filter((p) => p.events)
    .sort((a, b) => String(a.events.event_date ?? '9').localeCompare(String(b.events.event_date ?? '9')));
  const joined = new URLSearchParams(location.search).has('rejoint');

  render(`Bonjour ${ctx.profile?.display_name ?? ''}`,
    joined ? status('C’est noté : tu es inscrit. L’organisateur va valider ta participation.', 'ok') : null,
    error ? status(message(error), 'warn') : null,
    rows.map((p) => h('section', { class: 'card', 'aria-labelledby': `ev-${p.events.id}` },
      h('h2', { id: `ev-${p.events.id}` }, p.events.title),
      eventInfo(p.events),
      stateOf(p))),
    rows.length ? null : joinForm(),
    ctx.profile?.is_admin ? h('p', {}, h('a', { class: 'btn', href: 'admin.html' }, 'Organiser le Noël')) : null);
}

function joinForm() {
  const out = status();
  const submit = h('button', { type: 'submit', class: 'btn primary' }, 'Rejoindre');
  const f = h('form', { class: 'card', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    const code = normalizeInvite(f.code.value);
    if (!code) return say(out, 'Colle le code d’invitation.', 'warn');
    busy(submit, 'Inscription…', async () => {
      const { error } = await sb.rpc('join_event', { p_code: code });
      if (error) return say(out, message(error), 'warn');
      location.assign('./?rejoint=1');
    });
  } },
  h('h2', {}, 'Rejoindre un Noël'),
  h('div', { class: 'empty' }, emptyArt('noel'),
    h('p', {}, 'Tu n’es inscrit à aucun Noël pour l’instant. Ouvre le lien d’invitation, ou colle son code ici.')),
  field('code', 'Code d’invitation', { autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 40 }),
  submit, out);
  return f;
}
