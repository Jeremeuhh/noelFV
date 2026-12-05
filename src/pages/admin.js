// Organisation d'un Noël : événement, lien d'invitation, participants et foyers, exclusions, tirage,
// vidéos.
// Le tirage est calculé ici (draw.js) puis envoyé à admin_save_draw, qui le vérifie ; les paires
// ne sont jamais affichées ni gardées.
import { boot, render } from '../lib/layout.js';
import { sb, pageUrl } from '../lib/supabase.js';
import { h, clean, status, say, busy, field, copy, fmtDate, toLocalInput, fromLocalInput } from '../lib/dom.js';
import { message } from '../lib/errors.js';
import { newInviteCode, inviteLink, inviteMessage } from '../lib/invite.js';
import { planDraw } from '../lib/drawplan.js';
import { DrawError } from '../draw.js';
import { checkVideo, videoPath, megabytes } from '../lib/video.js';
import { uploadVideo } from '../lib/upload.js';
import { emptyArt } from '../decor/art.js';

const ctx = await boot({ auth: true, admin: true });

// Le code d'invitation n'est gardé en base que sous forme d'empreinte : on le garde sur cet appareil.
const codeKey = (id) => `noelfv:invitation:${id}`;
// uploads : envois en cours par participant, gardés hors du rendu pour survivre aux rafraîchissements.
const state = { events: [], ev: null, people: [], excl: [], videos: [], prog: null, confirmRedraw: false, uploads: {}, reset: null };
const SECTIONS = ['event', 'invite', 'people', 'excl', 'draw', 'videos'];
const slots = Object.fromEntries(SECTIONS.map((k) => [k, h('div', { id: `bloc-${k}` })]));
// Une zone de message par section, créée une fois pour que les lecteurs d'écran l'annoncent.
const outs = Object.fromEntries(SECTIONS.map((k) => [k, status()]));
const lead = h('p', { class: 'lead' });

const nameOf = (id) => state.people.find((p) => p.user_id === id)?.profiles?.display_name ?? 'Quelqu’un';
const name = (p) => p.profiles?.display_name ?? 'Sans nom';

async function start() {
  const { data, error } = await sb.from('events').select('id, title').order('created_at');
  if (error) return render('Organiser', h('p', { class: 'warn' }, message(error)));
  state.events = data;
  const wanted = new URLSearchParams(location.search).get('e');
  const id = (data.find((e) => e.id === wanted) ?? data[0])?.id;
  if (!id) {
    return render('Organiser', h('div', { class: 'empty' }, emptyArt('noel'),
      h('p', { class: 'lead' }, 'Aucun Noël pour l’instant. Crée le premier ci-dessous.')), createForm(true));
  }
  state.ev = { id };
  try { await load(); } catch (err) { return render('Organiser', h('p', { class: 'warn' }, message(err))); }
  render('Organiser', lead, eventsNav(), SECTIONS.map((k) => slots[k]), createForm(false));
  paint(...SECTIONS);
}

async function load() {
  const id = state.ev.id;
  const [e, p, x, g, v] = await Promise.all([
    sb.from('events').select('*').eq('id', id).single(),
    sb.from('participants').select('user_id, household, approved, created_at, profiles (display_name, email)')
      .eq('event_id', id).order('created_at'),
    sb.from('exclusions').select('giver_id, receiver_id').eq('event_id', id),
    sb.rpc('draw_progress', { p_event_id: id }).single(),
    sb.from('videos').select('user_id, path, size').eq('event_id', id),
  ]);
  const err = e.error || p.error || x.error || g.error || v.error;
  if (err) throw err;
  Object.assign(state, { ev: e.data, people: p.data, excl: x.data, prog: g.data, videos: v.data });
  lead.textContent = state.ev.title;
}

const builders = { event: eventCard, invite: inviteCard, people: peopleCard, excl: exclCard, draw: drawCard, videos: videosCard };

// Redessine des sections sans perdre le focus clavier (les contrôles ont des id stables).
function paint(...names) {
  const focused = document.activeElement?.id;
  for (const k of names.length ? names : ['invite', 'people', 'excl', 'draw', 'videos']) slots[k].replaceChildren(builders[k]());
  const again = focused && document.getElementById(focused);
  if (again && again !== document.activeElement) again.focus({ preventScroll: true });
}

// Action d'admin : bouton occupé, données relues, message dans la section, focus sur son titre si
// le bouton a disparu.
async function act(section, btn, label, run) {
  await busy(btn, label, async () => {
    let text, tone = 'ok';
    try { text = await run(); } catch (err) { text = err instanceof DrawError ? err.message : message(err); tone = 'warn'; }
    try { await load(); } catch (err) { text = message(err); tone = 'warn'; }
    paint();
    if (!document.activeElement || document.activeElement === document.body) document.getElementById(`t-${section}`)?.focus();
    say(outs[section], text, tone);
  });
}
const must = async (query) => { const { data, error } = await query; if (error) throw error; return data; };

// Erreur d'une Edge Function : son message, déjà rédigé en français, plutôt qu'un message générique.
async function fnError(error) {
  try {
    const body = await error.context?.json();
    if (body?.error) return { code: 'app', message: body.error };
  } catch { /* corps illisible : message générique */ }
  return error;
}

// Bouton à double clic pour les actions qu'on ne veut pas faire par mégarde. who : pour qui
// (ajouté au nom accessible, qui suit l'état armé).
function armed(label, confirmLabel, attrs, run, who = '') {
  const set = (text) => { btn.textContent = text; if (who) btn.setAttribute('aria-label', `${text} : ${who}`); };
  const btn = h('button', { type: 'button', ...attrs, onclick: () => {
    if (btn.dataset.armed) return run(btn);
    btn.dataset.armed = '1';
    set(confirmLabel);
  }, onblur: () => { if (!btn.disabled) { delete btn.dataset.armed; set(label); } } }, label);
  set(label);
  return btn;
}

const card = (key, title, ...kids) => h('section', { class: 'card', 'aria-labelledby': `t-${key}` },
  h('h2', { id: `t-${key}`, tabindex: '-1' }, title), ...kids, outs[key]);

// ---------- Choix et création d'un Noël ----------

function eventsNav() {
  if (state.events.length < 2) return null;
  return h('nav', { 'aria-label': 'Noëls organisés' }, h('ul', { class: 'roster' }, state.events.map((e) => h('li', { class: e.id === state.ev.id ? 'in' : '' },
    h('a', { href: `admin.html?e=${e.id}`, ...(e.id === state.ev.id ? { 'aria-current': 'page' } : {}) }, e.title)))));
}

function createForm(open) {
  const out = status();
  const btn = h('button', { type: 'submit', class: 'btn' }, 'Créer');
  const form = h('form', { novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    const title = clean(form['nouveau-titre'].value, 120);
    if (!title) return say(out, 'Donne un titre à ce Noël.', 'warn');
    busy(btn, 'Création…', async () => {
      const { data, error } = await sb.from('events').insert({ title }).select('id').single();
      if (error) return say(out, message(error), 'warn');
      location.assign(`admin.html?e=${data.id}`);
    });
  } }, field('nouveau-titre', 'Titre du nouveau Noël', { maxlength: 120, placeholder: 'Noël canadien 2027' }), btn, out);
  return h('details', { class: 'card more', ...(open ? { open: true } : {}) }, h('summary', {}, 'Créer un autre Noël'), form);
}

// ---------- L'événement ----------

function eventCard() {
  const ev = state.ev;
  const save = h('button', { type: 'submit', class: 'btn primary', id: 'ev-save' }, 'Enregistrer');
  const form = h('form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); saveEvent(form, save); } },
    field('ev-title', 'Titre', { value: ev.title, maxlength: 120, required: true }),
    h('div', { class: 'grid' },
      field('ev-budget', 'Budget (€)', { type: 'number', min: 0, step: '0.01', inputmode: 'decimal', value: ev.budget ?? '' }),
      field('ev-date', 'Date', { type: 'date', value: ev.event_date ?? '' })),
    field('ev-place', 'Lieu', { value: ev.place ?? '', maxlength: 120, autocomplete: 'off' }),
    field('ev-message', 'Message aux participants', { tag: 'textarea', rows: 3, maxlength: 600, value: ev.message ?? '' },
      'Affiché sur la page de chacun, avec son cadeau.'),
    field('ev-reveal', 'Ouverture des cadeaux', { type: 'datetime-local', value: toLocalInput(ev.reveal_at) },
      'Laisse vide pour que chacun puisse ouvrir son cadeau dès le tirage.'),
    save);
  return card('event', 'L’événement', form);
}

async function saveEvent(form, btn) {
  const title = clean(form['ev-title'].value, 120);
  if (!title) return say(outs.event, 'Le titre ne peut pas être vide.', 'warn');
  const raw = form['ev-budget'].value.trim();
  const budget = raw === '' ? null : Number(raw);
  if (budget != null && !(budget >= 0 && budget < 1e7)) return say(outs.event, 'Le budget doit être un montant positif.', 'warn');
  const row = {
    title, budget,
    event_date: form['ev-date'].value || null,
    place: clean(form['ev-place'].value, 120) || null,
    message: clean(form['ev-message'].value, 600) || null,
    reveal_at: fromLocalInput(form['ev-reveal'].value),
  };
  await busy(btn, 'Enregistrement…', async () => {
    const { error } = await sb.from('events').update(row).eq('id', state.ev.id);
    if (error) return say(outs.event, message(error), 'warn');
    Object.assign(state.ev, row);
    lead.textContent = title;
    paint('draw');
    say(outs.event, 'Enregistré.', 'ok');
  });
}

// ---------- Invitations ----------

function inviteCard() {
  const ev = state.ev;
  const code = localStorage.getItem(codeKey(ev.id));
  const link = code ? inviteLink(code, pageUrl()) : '';
  const open = h('input', { type: 'checkbox', id: 'inv-open', checked: ev.invites_open, onchange: toggleInvites });
  return card('invite', 'Invitations',
    h('label', { class: 'check', for: 'inv-open' }, open, 'Inscriptions ouvertes'),
    h('p', { class: 'hint' }, ev.status === 'drawn'
      ? 'Après le tirage, un nouvel inscrit est un retardataire : valide-le, puis ajoute-le au tirage.'
      : 'Toute personne qui a le lien peut s’inscrire ; tu valides ensuite chaque inscription.'),
    link
      ? [h('div', { class: 'share' }, h('label', { for: 'inv-link' }, 'Lien à partager'),
          h('input', { id: 'inv-link', readonly: true, value: link, onfocus: (e) => e.target.select() })),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'btn primary', id: 'inv-copy', onclick: () => copy(link, outs.invite) }, 'Copier le lien'),
          typeof navigator.share === 'function'
            ? h('button', { type: 'button', class: 'btn', id: 'inv-share', onclick: () => shareText(inviteMessage(link), outs.invite) }, 'Partager')
            : null,
          armed('Nouveau lien', 'Confirmer : l’ancien lien ne marchera plus', { class: 'btn', id: 'inv-new' }, newLink))]
      : [h('p', {}, ev.invite_code_hash
          ? 'Un lien existe, mais il n’est pas gardé sur cet appareil (la base n’en garde qu’une empreinte). Crée un nouveau lien pour le partager : l’ancien ne marchera plus.'
          : 'Pas encore de lien d’invitation.'),
        h('button', { type: 'button', class: 'btn primary', id: 'inv-new', onclick: (e) => newLink(e.currentTarget) },
          ev.invite_code_hash ? 'Remplacer le lien' : 'Créer le lien d’invitation')]);
}

async function newLink(btn) {
  const code = newInviteCode();
  await busy(btn, 'Création…', async () => {
    const { error } = await sb.rpc('admin_set_invite_code', { p_event_id: state.ev.id, p_code: code });
    if (error) return say(outs.invite, message(error), 'warn');
    localStorage.setItem(codeKey(state.ev.id), code);
    state.ev.invite_code_hash = state.ev.invite_code_hash || 'défini';
    paint('invite');
    document.getElementById('inv-copy')?.focus();
    say(outs.invite, 'Nouveau lien créé. L’ancien ne marche plus.', 'ok');
  });
}

// Feuille de partage du téléphone (Snapchat, Messages…), avec un texte prêt à envoyer.
async function shareText(text, out) {
  try {
    await navigator.share({ text });
  } catch (e) {
    if (e.name !== 'AbortError') say(out, 'Partage impossible ici : utilise « Copier le lien ».', 'warn');
  }
}

async function toggleInvites(e) {
  const on = e.target.checked;
  const { error } = await sb.from('events').update({ invites_open: on }).eq('id', state.ev.id);
  if (error) { e.target.checked = !on; return say(outs.invite, message(error), 'warn'); }
  state.ev.invites_open = on;
  say(outs.invite, on ? 'Inscriptions ouvertes.' : 'Inscriptions fermées : le lien ne permet plus de s’inscrire.', 'ok');
}

// ---------- Participants ----------

function peopleCard() {
  const { people, ev } = state;
  const pending = people.filter((p) => !p.approved);
  const approved = people.filter((p) => p.approved);
  const households = [...new Set(approved.map((p) => p.household?.trim()).filter(Boolean))];
  const meIn = people.some((p) => p.user_id === ctx.user.id);
  return card('people', `Participants (${approved.length})`,
    state.reset ? resetBox(state.reset) : null,
    pending.length ? [h('h3', {}, `En attente de validation (${pending.length})`), h('ul', { class: 'admin-list' }, pending.map(pendingRow))] : null,
    approved.length ? h('ul', { class: 'admin-list' }, approved.map(personRow))
      : pending.length ? h('p', { class: 'muted' }, 'Personne n’est encore validé.')
      : h('div', { class: 'empty' }, emptyArt('personne'),
        h('p', {}, 'Personne n’est encore inscrit. Partage le lien d’invitation ci-dessus : chacun crée son compte en l’ouvrant.')),
    h('datalist', { id: 'foyers' }, households.map((v) => h('option', { value: v }))),
    h('p', { class: 'hint' }, 'Les membres d’un même foyer ne se tirent jamais entre eux.'
      + (ev.status === 'drawn' ? ' Après le tirage, foyers et retraits ne comptent qu’au prochain tirage.' : '')),
    meIn ? null : h('button', { type: 'button', class: 'btn', id: 'me-join', onclick: (e) => act('people', e.currentTarget, 'Ajout…', async () => {
      await must(sb.from('participants').insert({ event_id: ev.id, user_id: ctx.user.id, approved: true }));
      return 'Tu participes à ce Noël.';
    }) }, 'Participer moi aussi'));
}

const who = (p) => h('span', { class: 'who' }, name(p), p.user_id === ctx.user.id ? ' (toi)' : '', h('small', {}, p.profiles?.email ?? ''));

function pendingRow(p) {
  return h('li', {}, who(p),
    h('button', { type: 'button', class: 'btn small primary', id: `ok-${p.user_id}`, 'aria-label': `Valider ${name(p)}`,
      onclick: (e) => act('people', e.currentTarget, 'Validation…', async () => {
        await must(sb.from('participants').update({ approved: true }).eq('event_id', state.ev.id).eq('user_id', p.user_id));
        return state.ev.status === 'drawn' ? `${name(p)} est validé : ajoute-le au tirage plus bas.` : `${name(p)} est validé.`;
      }) }, 'Valider'),
    armed('Refuser', 'Confirmer le refus', { class: 'btn small danger', id: `no-${p.user_id}` },
      (btn) => removePerson(p, btn, `L’inscription de ${name(p)} est refusée.`), name(p)));
}

function personRow(p) {
  const input = h('input', { id: `foyer-${p.user_id}`, list: 'foyers', maxlength: 40, placeholder: 'Foyer', value: p.household ?? '',
    'aria-label': `Foyer de ${name(p)}`, autocomplete: 'off', onchange: () => saveHousehold(p, input) });
  return h('li', {}, who(p), input,
    h('button', { type: 'button', class: 'btn small', id: `reset-${p.user_id}`, 'aria-label': `Lien de réinitialisation : ${name(p)}`,
      onclick: (e) => resetLink(p, e.currentTarget) }, 'Lien de réinitialisation'),
    armed('Retirer', 'Confirmer le retrait', { class: 'btn small danger', id: `out-${p.user_id}` },
      (btn) => removePerson(p, btn, state.ev.status === 'drawn'
        ? `${name(p)} est retiré. Relance le tirage pour que tout le monde ait un destinataire valide.`
        : `${name(p)} est retiré.`), name(p)));
}

// Mot de passe oublié, sans mail : l'Edge Function admin-reset-link crée un lien à usage unique
// (24 h), que l'organisateur envoie lui-même. Aucun mail ne part.
async function resetLink(p, btn) {
  await act('people', btn, 'Création…', async () => {
    const { data, error } = await sb.functions.invoke('admin-reset-link', { body: { user_id: p.user_id } });
    if (error) throw await fnError(error);
    state.reset = { who: name(p), link: data.link };
    return `Lien créé pour ${name(p)}.`;
  });
  document.getElementById('reset-copy')?.focus();
}

function resetBox(r) {
  const text = `Voici ton lien pour choisir un nouveau mot de passe du Noël canadien (une seule fois, pendant 24 h) : ${r.link}`;
  return h('div', { class: 'reset-box', role: 'group', 'aria-labelledby': 'reset-title' },
    h('p', { id: 'reset-title' }, h('strong', {}, `Lien de réinitialisation pour ${r.who}`),
      ' : il marche une seule fois, pendant 24 heures. Envoie-le-lui en message privé.'),
    h('div', { class: 'share' }, h('label', { for: 'reset-link' }, 'Lien à envoyer'),
      h('input', { id: 'reset-link', readonly: true, value: r.link, onfocus: (e) => e.target.select() })),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn primary', id: 'reset-copy', onclick: () => copy(r.link, outs.people) }, 'Copier le lien'),
      typeof navigator.share === 'function'
        ? h('button', { type: 'button', class: 'btn', id: 'reset-share', onclick: () => shareText(text, outs.people) }, 'Partager')
        : null,
      h('button', { type: 'button', class: 'btn', id: 'reset-close', onclick: () => {
        state.reset = null;
        paint('people');
        document.getElementById('t-people')?.focus();
      } }, 'Fermer')));
}

function removePerson(p, btn, done) {
  return act('people', btn, 'Retrait…', async () => {
    const video = state.videos.find((v) => v.user_id === p.user_id);
    if (video) await dropVideo(video);
    await must(sb.from('participants').delete().eq('event_id', state.ev.id).eq('user_id', p.user_id));
    return done;
  });
}

async function saveHousehold(p, input) {
  const v = clean(input.value, 40) || null;
  if ((p.household?.trim() || null) === v) return;
  const { error } = await sb.from('participants').update({ household: v }).eq('event_id', state.ev.id).eq('user_id', p.user_id);
  if (error) return say(outs.people, message(error), 'warn');
  p.household = v;
  say(outs.people, v ? `${name(p)} : foyer « ${v} ».` : `${name(p)} n’a plus de foyer.`, 'ok');
  try { state.prog = await must(sb.rpc('draw_progress', { p_event_id: state.ev.id }).single()); paint('draw'); } catch { /* compteur rafraîchi plus tard */ }
}

// ---------- Exclusions ----------

function exclCard() {
  const { people, excl } = state;
  const select = (id, label) => {
    const f = field(id, label, { tag: 'select' });
    f.querySelector('select').append(...people.map((p) => h('option', { value: p.user_id }, name(p))));
    return f;
  };
  const both = h('input', { type: 'checkbox', id: 'x-both', checked: true });
  const add = h('button', { type: 'submit', class: 'btn', id: 'x-add' }, 'Ajouter l’exclusion');
  const form = h('form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); addExclusion(form, add); } },
    h('div', { class: 'grid' }, select('x-giver', 'Qui offre'), select('x-receiver', 'N’offre pas à')),
    h('label', { class: 'check', for: 'x-both' }, both, 'Dans les deux sens'), add);
  if (people.length > 1) form['x-receiver'].selectedIndex = 1;
  return card('excl', 'Exclusions',
    h('p', { class: 'hint' }, 'En plus des foyers : un couple qui ne vit pas ensemble, le cadeau de l’an dernier…'),
    excl.length
      ? h('ul', { class: 'admin-list' }, excl.map((x) => {
          const label = `${nameOf(x.giver_id)} n’offre pas à ${nameOf(x.receiver_id)}`;
          return h('li', {}, h('span', { class: 'who' }, label),
            h('button', { type: 'button', class: 'btn small danger', id: `x-${x.giver_id}-${x.receiver_id}`, 'aria-label': `Supprimer : ${label}`,
              onclick: (e) => act('excl', e.currentTarget, 'Suppression…', async () => {
                await must(sb.from('exclusions').delete().eq('event_id', state.ev.id).eq('giver_id', x.giver_id).eq('receiver_id', x.receiver_id));
                return 'Exclusion supprimée.';
              }) }, 'Supprimer'));
        }))
      : h('p', { class: 'muted' }, 'Aucune exclusion.'),
    people.length > 1 ? form : null);
}

function addExclusion(form, btn) {
  const g = form['x-giver'].value, r = form['x-receiver'].value;
  if (!g || !r || g === r) return say(outs.excl, 'Choisis deux personnes différentes.', 'warn');
  const rows = [{ event_id: state.ev.id, giver_id: g, receiver_id: r }];
  if (form['x-both'].checked) rows.push({ event_id: state.ev.id, giver_id: r, receiver_id: g });
  return act('excl', btn, 'Ajout…', async () => {
    await must(sb.from('exclusions').upsert(rows, { onConflict: 'event_id,giver_id,receiver_id', ignoreDuplicates: true }));
    return rows.length > 1 ? `${nameOf(g)} et ${nameOf(r)} ne se tireront pas.` : `${nameOf(g)} n’offrira pas à ${nameOf(r)}.`;
  });
}

// ---------- Tirage ----------

const stat = (n, label) => h('li', {}, h('strong', {}, String(n)), label);

function drawCard() {
  const { ev, prog, people } = state;
  const pending = people.filter((p) => !p.approved).length;
  if (ev.status !== 'drawn') {
    const ready = prog.approved_count >= 3;
    return card('draw', 'Tirage',
      h('ul', { class: 'stats' }, stat(prog.approved_count, 'participants validés'), stat(prog.households_count, 'foyers'), stat(prog.exclusions_count, 'exclusions')),
      pending ? h('p', { class: 'warn' }, `${pending} inscription${pending > 1 ? 's' : ''} en attente : valide-les avant, sinon elles ne seront pas dans le tirage.`) : null,
      h('p', {}, 'Le tirage se fait dans ton navigateur puis il est enregistré. Personne ne voit les paires, pas même toi.'),
      h('button', { type: 'button', class: 'btn primary big', id: 'draw-go', disabled: !ready, onclick: (e) => runDraw(e.currentTarget) }, 'Lancer le tirage'),
      ready ? null : h('p', { class: 'hint' }, 'Il faut au moins 3 participants validés.'));
  }
  const later = ev.reveal_at && new Date(ev.reveal_at) > new Date();
  const late = prog.unassigned_user_ids ?? [];
  return card('draw', 'Tirage',
    h('p', { class: 'ok-box' }, `Tirage fait${ev.draw_version > 1 ? ` (${ev.draw_version}ᵉ version)` : ''}. `,
      later ? `Les cadeaux s’ouvriront le ${fmtDate(ev.reveal_at)}.` : 'Chacun peut ouvrir son cadeau.'),
    h('ul', { class: 'stats' },
      stat(`${prog.assigned_count}/${prog.approved_count}`, 'dans le tirage'),
      stat(prog.opened_count, prog.opened_count > 1 ? 'cadeaux ouverts' : 'cadeau ouvert'),
      stat(prog.videos_count, prog.videos_count > 1 ? 'vidéos' : 'vidéo')),
    late.length ? [h('h3', {}, 'Retardataires'),
      h('p', { class: 'hint' }, 'Validés après le tirage. Les ajouter ne change le destinataire que d’une seule personne, de préférence quelqu’un qui n’a pas encore ouvert son cadeau.'),
      h('ul', { class: 'admin-list' }, late.map((id) => h('li', {}, h('span', { class: 'who' }, nameOf(id)),
        h('button', { type: 'button', class: 'btn small primary', id: `late-${id}`, 'aria-label': `Ajouter ${nameOf(id)} au tirage`,
          onclick: (e) => act('draw', e.currentTarget, 'Ajout…', async () => {
            await must(sb.rpc('admin_add_latecomer', { p_event_id: ev.id, p_user_id: id }));
            return `${nameOf(id)} fait partie du tirage.`;
          }) }, 'Ajouter au tirage'))))] : null,
    pending ? h('p', { class: 'hint' }, `${pending} inscription${pending > 1 ? 's' : ''} en attente de validation.`) : null,
    // Mail « c'est tiré » : Edge Function notify-drawn, affichée une fois déployée avec son SMTP.
    import.meta.env.VITE_NOTIFY_DRAWN === 'on'
      ? h('button', { type: 'button', class: 'btn', id: 'draw-notify', onclick: (e) => act('draw', e.currentTarget, 'Envoi…', async () => {
          const { data, error } = await sb.functions.invoke('notify-drawn', { body: { event_id: ev.id } });
          if (error) throw error;
          return `Mail envoyé à ${data.sent} participant${data.sent > 1 ? 's' : ''}.` + (data.failed ? ` ${data.failed} envoi(s) en échec.` : '');
        }) }, 'Prévenir tout le monde par mail')
      : null,
    redraw());
}

function redraw() {
  const { prog } = state;
  if (!state.confirmRedraw) {
    return h('button', { type: 'button', class: 'btn danger', id: 'draw-again', onclick: () => {
      state.confirmRedraw = true; paint('draw'); document.getElementById('draw-confirm')?.focus();
    } }, 'Relancer le tirage');
  }
  const opened = prog.opened_count;
  return h('div', { class: 'confirm', role: 'group', 'aria-labelledby': 'draw-confirm' },
    h('p', { id: 'draw-confirm', tabindex: '-1' }, h('strong', {}, 'Relancer le tirage ? '),
      opened ? `${opened} personne${opened > 1 ? 's ont' : ' a'} déjà ouvert son cadeau : tout le monde aura un nouveau destinataire, y compris ${opened > 1 ? 'elles' : 'elle'}.`
        : 'Tout le monde aura un nouveau destinataire.'),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn danger', id: 'draw-redo', onclick: (e) => runDraw(e.currentTarget) }, 'Oui, relancer'),
      h('button', { type: 'button', class: 'btn', id: 'draw-cancel', onclick: () => {
        state.confirmRedraw = false; paint('draw'); document.getElementById('draw-again')?.focus();
      } }, 'Annuler')));
}

function runDraw(btn) {
  return act('draw', btn, 'Tirage en cours…', async () => {
    state.confirmRedraw = false;
    await load(); // tirer sur les inscriptions, foyers et exclusions à jour
    const people = state.people.filter((p) => p.approved).map((p) => ({ user_id: p.user_id, name: name(p), household: p.household }));
    const { pairs, mutual } = planDraw(people, state.excl);
    await must(sb.rpc('admin_save_draw', { p_event_id: state.ev.id, p_pairs: pairs }));
    return `Tirage enregistré pour ${people.length} participants.`
      + (mutual ? ' Avec ces contraintes, deux personnes s’offrent forcément leur cadeau l’une à l’autre.' : '');
  });
}

// ---------- Vidéos ----------

// Créée une fois : reste ouverte d'un rafraîchissement à l'autre.
const handbrake = h('details', { class: 'more', id: 'aide-handbrake' },
  h('summary', {}, 'Vidéo trop lourde ou refusée ? La réduire avec HandBrake'),
  h('ol', { class: 'list' },
    h('li', {}, 'Installe HandBrake, gratuit : ', h('a', { href: 'https://handbrake.fr/', rel: 'noopener noreferrer', target: '_blank' }, 'handbrake.fr'), '.'),
    h('li', {}, 'Ouvre la vidéo dans HandBrake.'),
    h('li', {}, 'Préréglage (Preset) : General › Fast 720p30.'),
    h('li', {}, 'Format : MP4, puis Start Encode.'),
    h('li', {}, 'Dépose ici le fichier obtenu (en général bien moins de 45 Mo).')));

function videosCard() {
  const approved = state.people.filter((p) => p.approved);
  return card('videos', `Vidéos (${state.videos.length}/${approved.length})`,
    h('p', { class: 'hint' }, 'Une vidéo par participant, visible par lui seul sur sa page cadeau. MP4 ou MOV, 50 Mo maximum : vise du 720p de moins de 45 Mo.'),
    approved.length ? h('ul', { class: 'admin-list' }, approved.map(videoRow)) : h('p', { class: 'muted' }, 'Valide d’abord des participants.'),
    handbrake);
}

function videoRow(p) {
  const video = state.videos.find((v) => v.user_id === p.user_id);
  const up = state.uploads[p.user_id];
  const input = h('input', { type: 'file', id: `vid-${p.user_id}`, class: 'sr-only', accept: 'video/mp4,video/quicktime,.mp4,.m4v,.mov',
    'aria-label': `Vidéo de ${name(p)}`, disabled: !!up, onchange: () => sendVideo(p, input) });
  return h('li', {}, h('span', { class: 'who' }, name(p),
    h('small', {}, up ? 'Envoi en cours…' : video ? `Vidéo déposée · ${megabytes(video.size)}` : 'Pas encore de vidéo')),
    up ? [up.bar, up.text] : h('label', { class: 'btn small file' }, video ? 'Remplacer' : 'Choisir une vidéo', input),
    video && !up ? armed('Supprimer', 'Confirmer la suppression', { class: 'btn small danger', id: `vdel-${p.user_id}` },
      (btn) => act('videos', btn, 'Suppression…', async () => { await dropVideo(video); return `Vidéo de ${name(p)} supprimée.`; }),
      `vidéo de ${name(p)}`) : null);
}

async function sendVideo(p, input) {
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const ok = checkVideo(file);
  if (ok.error) { handbrake.open = true; return say(outs.videos, `${name(p)} : ${ok.error}`, 'warn'); }
  const bar = h('progress', { max: 100, value: 0, 'aria-label': `Envoi de la vidéo de ${name(p)}` });
  const pct = h('span', { class: 'pct', 'aria-hidden': 'true' }, '0 %');
  state.uploads[p.user_id] = { bar, text: pct };
  paint('videos');
  say(outs.videos, `Envoi de la vidéo de ${name(p)}…`);
  const path = videoPath(state.ev.id, p.user_id);
  let text, tone = 'ok';
  try {
    await uploadVideo(file, path, ok.type, (f) => { bar.value = Math.floor(f * 100); pct.textContent = `${bar.value} %`; });
    await must(sb.from('videos').upsert({ event_id: state.ev.id, user_id: p.user_id, path, size: file.size, mime: ok.type }));
    text = `Vidéo de ${name(p)} envoyée (${megabytes(file.size)}).`;
  } catch (err) { text = message(err); tone = 'warn'; }
  delete state.uploads[p.user_id];
  try { await load(); } catch { /* la liste se mettra à jour au prochain chargement */ }
  paint();
  document.getElementById(`vid-${p.user_id}`)?.focus();
  say(outs.videos, text, tone);
}

async function dropVideo(video) {
  const { error } = await sb.storage.from('videos').remove([video.path]);
  if (error) throw error;
  await must(sb.from('videos').delete().eq('event_id', state.ev.id).eq('user_id', video.user_id));
}

// Quitter la page pendant un envoi l'interromprait (il reprendra au prochain essai).
addEventListener('beforeunload', (e) => { if (Object.keys(state.uploads).length) e.preventDefault(); });

// En dernier : start() utilise les constantes ci-dessus.
if (ctx) await start();
