// Organisation d'un Noël : événement, lien d'invitation, participants et foyers, exclusions, tirage,
// calendrier de l'Avent (cases datées, petit mot, photos et vidéos, mail au déblocage).
// Le tirage est calculé ici (draw.js) puis envoyé à admin_save_draw, qui le vérifie ; les paires
// ne sont jamais affichées ni gardées.
import { boot, render } from '../lib/layout.js';
import { sb, pageUrl } from '../lib/supabase.js';
import { h, clean, cleanText, status, say, busy, field, copy, fmtDate, toLocalInput, fromLocalInput } from '../lib/dom.js';
import { message } from '../lib/errors.js';
import { newInviteCode, inviteLink, inviteMessage } from '../lib/invite.js';
import { planDraw } from '../lib/drawplan.js';
import { DrawError } from '../draw.js';
import { MAX_VIDEO, megabytes } from '../lib/video.js';
import { uploadVideo } from '../lib/upload.js';
import { classify, compressImage, videoInfo, mediaPath, posterPath } from '../lib/media.js';
import { parisToIso, isoToParis, dayLabel, hourLabel, whenLabel } from '../lib/paris.js';
import { emptyArt } from '../decor/art.js';

const ctx = await boot({ auth: true, admin: true });

// Le code d'invitation n'est gardé en base que sous forme d'empreinte : on le garde sur cet appareil.
const codeKey = (id) => `noelfv:invitation:${id}`;
// uploads : envois en cours par case, gardés hors du rendu pour survivre aux rafraîchissements.
// thumbs : URLs signées des vignettes (chemin -> URL), gardées d'un rafraîchissement à l'autre.
const state = { events: [], ev: null, people: [], excl: [], items: [], prog: null, confirmRedraw: false, uploads: {}, thumbs: {}, reset: null, dateEdit: null, dateDone: null };
const SECTIONS = ['event', 'invite', 'people', 'excl', 'draw', 'advent'];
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
    sb.from('advent_items')
      .select('id, unlock_at, title, message, notify, notified_at, advent_media (id, kind, path, poster_path, size, mime, position), advent_openings (count)')
      .eq('event_id', id).order('unlock_at').order('position', { referencedTable: 'advent_media' }),
  ]);
  const err = e.error || p.error || x.error || g.error || v.error;
  if (err) throw err;
  Object.assign(state, { ev: e.data, people: p.data, excl: x.data, prog: g.data, items: v.data });
  lead.textContent = state.ev.title;
  await signThumbs();
}

// Vignettes des médias (photo, ou affiche d'une vidéo), signées par lot ; une vignette manquante
// n'empêche rien.
async function signThumbs() {
  const paths = state.items.flatMap((it) => it.advent_media.map((m) => (m.kind === 'image' ? m.path : m.poster_path)))
    .filter((p) => p && !state.thumbs[p]);
  if (!paths.length) return;
  const { data } = await sb.storage.from('videos').createSignedUrls(paths, 3600);
  for (const d of data ?? []) if (d.signedUrl) state.thumbs[d.path] = d.signedUrl;
}

const builders = { event: eventCard, invite: inviteCard, people: peopleCard, excl: exclCard, draw: drawCard, advent: adventCard };

// Redessine des sections sans perdre le focus clavier (les contrôles ont des id stables).
function paint(...names) {
  const focused = document.activeElement?.id;
  for (const k of names.length ? names : ['invite', 'people', 'excl', 'draw', 'advent']) slots[k].replaceChildren(builders[k]());
  const again = focused && document.getElementById(focused);
  if (again && again !== document.activeElement) again.focus({ preventScroll: true });
}

// Action d'admin : bouton occupé, données relues, message dans la section, focus sur son titre si
// le bouton a disparu.
async function act(section, btn, label, run) {
  await busy(btn, label, async () => {
    let text, tone = 'ok';
    state.dateDone = null;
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
      'Affiché sur la page de chacun avec son tirage, et dans le mail du tirage.'),
    field('ev-reveal', 'Révélation du tirage', { type: 'datetime-local', value: toLocalInput(ev.reveal_at) },
      'Facultatif. Avant cette date, personne ne sait à qui il offre : ce n’est pas le jour de l’échange. Laisse vide pour que chacun le découvre dès le tirage.'),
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

// Révélation le jour de l'échange ou après : personne ne saurait à temps à qui offrir son cadeau.
function revealWarning(ev) {
  if (!ev.reveal_at || !ev.event_date || new Date(ev.reveal_at) < new Date(`${ev.event_date}T00:00`)) return null;
  return h('p', { class: 'warn', id: 'reveal-late' }, `La révélation du tirage (${fmtDate(ev.reveal_at)}) tombe le jour de l’échange ou après : personne ne saura à temps à qui offrir son cadeau. Avance-la ou vide-la dans « L’événement ».`);
}

function drawCard() {
  const { ev, prog, people } = state;
  const pending = people.filter((p) => !p.approved).length;
  if (ev.status !== 'drawn') {
    const ready = prog.approved_count >= 3;
    return card('draw', 'Tirage',
      h('ul', { class: 'stats' }, stat(prog.approved_count, 'participants validés'), stat(prog.households_count, 'foyers'), stat(prog.exclusions_count, 'exclusions')),
      pending ? h('p', { class: 'warn' }, `${pending} inscription${pending > 1 ? 's' : ''} en attente : valide-les avant, sinon elles ne seront pas dans le tirage.`) : null,
      revealWarning(ev),
      h('p', {}, 'Le tirage se fait dans ton navigateur puis il est enregistré. Personne ne voit les paires, pas même toi.'),
      h('button', { type: 'button', class: 'btn primary big', id: 'draw-go', disabled: !ready, onclick: (e) => runDraw(e.currentTarget) }, 'Lancer le tirage'),
      ready ? null : h('p', { class: 'hint' }, 'Il faut au moins 3 participants validés.'));
  }
  const later = ev.reveal_at && new Date(ev.reveal_at) > new Date();
  const late = prog.unassigned_user_ids ?? [];
  return card('draw', 'Tirage',
    h('p', { class: 'ok-box' }, `Tirage fait${ev.draw_version > 1 ? ` (${ev.draw_version}ᵉ version)` : ''}. `,
      later ? `Chacun découvrira à qui il offre le ${fmtDate(ev.reveal_at)}.` : 'Chacun peut voir à qui il offre.'),
    revealWarning(ev),
    h('ul', { class: 'stats' },
      stat(`${prog.assigned_count}/${prog.approved_count}`, 'dans le tirage'),
      stat(prog.opened_count, prog.opened_count > 1 ? 'tirages découverts' : 'tirage découvert')),
    late.length ? [h('h3', {}, 'Retardataires'),
      h('p', { class: 'hint' }, 'Validés après le tirage. Les ajouter ne change le destinataire que d’une seule personne, de préférence quelqu’un qui n’a pas encore découvert son tirage.'),
      h('ul', { class: 'admin-list' }, late.map((id) => h('li', {}, h('span', { class: 'who' }, nameOf(id)),
        h('button', { type: 'button', class: 'btn small primary', id: `late-${id}`, 'aria-label': `Ajouter ${nameOf(id)} au tirage`,
          onclick: (e) => act('draw', e.currentTarget, 'Ajout…', async () => {
            await must(sb.rpc('admin_add_latecomer', { p_event_id: ev.id, p_user_id: id }));
            return `${nameOf(id)} fait partie du tirage.`;
          }) }, 'Ajouter au tirage'))))] : null,
    pending ? h('p', { class: 'hint' }, `${pending} inscription${pending > 1 ? 's' : ''} en attente de validation.`) : null,
    // Mail du tirage : Edge Function notify-drawn, affichée une fois déployée avec son SMTP. Chacun
    // reçoit le nom de la personne à qui il offre ; renvoyable, les paires restent celles en base.
    import.meta.env.VITE_NOTIFY_DRAWN === 'on'
      ? [h('button', { type: 'button', class: 'btn', id: 'draw-notify', onclick: (e) => act('draw', e.currentTarget, 'Envoi…', async () => {
          const { data, error } = await sb.functions.invoke('notify-drawn', { body: { event_id: ev.id } });
          if (error) throw error;
          return `Mail envoyé à ${data.sent} participant${data.sent > 1 ? 's' : ''}.` + (data.failed ? ` ${data.failed} envoi(s) en échec.` : '')
            + (data.unassigned ? ` ${data.unassigned} pas encore dans le tirage : ajoute-les d’abord.` : '');
        }) }, 'Envoyer à chacun son tirage par mail'),
        h('p', { class: 'hint' }, later
          ? `Avant le ${fmtDate(ev.reveal_at)}, ce mail annonce seulement cette date, sans nom.`
          : 'Chacun reçoit le nom de la personne à qui il offre, ses envies et les détails. Le compte d’envoi garde une copie de chaque mail.')]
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
      opened ? `${opened} personne${opened > 1 ? 's ont' : ' a'} déjà découvert à qui ${opened > 1 ? 'elles offrent' : 'elle offre'} : tout le monde aura un nouveau destinataire, y compris ${opened > 1 ? 'elles' : 'elle'}.`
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

// ---------- Calendrier de l'Avent ----------

const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,.heic,.heif,video/mp4,video/quicktime,.mp4,.m4v,.mov';
const appError = (text) => Object.assign(new Error(text), { code: 'app' });
const kindOf = (m) => (m.kind === 'video' ? 'Vidéo' : 'Photo');
const caseName = (it) => `${dayLabel(it.unlock_at)} à ${hourLabel(it.unlock_at)}`;
const MESSAGE_MAX = 1000;
const MESSAGE_HINT = 'Affiché à l’ouverture de la case, au-dessus des photos, et dans le mail aux participants. Texte simple, retours à la ligne compris, 1000 caractères au plus.';
const messageField = (id, value = '') => field(id, 'Petit mot (facultatif)',
  { tag: 'textarea', rows: 4, maxlength: MESSAGE_MAX, value, placeholder: 'Ce matin, on a sorti les boules de Noël du grenier…' }, MESSAGE_HINT);

// Date proposée pour une nouvelle case : le lendemain de la dernière, sinon aujourd'hui (Paris).
function nextDate() {
  const last = state.items.at(-1);
  if (!last) return isoToParis(new Date().toISOString()).date;
  const d = new Date(`${isoToParis(last.unlock_at).date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function adventCard() {
  const approved = state.people.filter((p) => p.approved).length;
  const n = state.items.length;
  return card('advent', `Calendrier de l’Avent (${n} case${n > 1 ? 's' : ''})`,
    h('p', { class: 'hint' }, 'Chaque case se débloque à sa date et à son heure (heure de Paris) pour tous les participants validés, avec son petit mot, ses photos et ses vidéos. Au déblocage, chacun reçoit un mail « Une nouvelle surprise t’attend », sauf si tu le coupes pour la case. Photos JPEG, PNG, WebP ou GIF, allégées dans ton navigateur ; vidéos MP4 ou MOV de 50 Mo maximum.'),
    addItemForm(),
    n ? h('ol', { class: 'adv-admin' }, state.items.map((it) => itemRow(it, approved))) : h('p', { class: 'muted' }, 'Aucune case pour l’instant.'),
    handbrake);
}

function addItemForm() {
  const btn = h('button', { type: 'submit', class: 'btn', id: 'adv-add' }, 'Ajouter la case');
  const form = h('form', { class: 'adv-form', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    const unlock = parisToIso(form['adv-date'].value, form['adv-time'].value);
    if (!unlock) return say(outs.advent, 'Choisis une date et une heure valides.', 'warn');
    const title = clean(form['adv-title'].value, 80) || null;
    const message = cleanText(form['adv-message'].value, MESSAGE_MAX) || null;
    const notify = form['adv-notify'].checked;
    act('advent', btn, 'Ajout…', async () => {
      await must(sb.from('advent_items').insert({ event_id: state.ev.id, unlock_at: unlock, title, message, notify }));
      return `Case du ${whenLabel(unlock)} ajoutée : dépose-y des photos et des vidéos.`;
    });
  } },
  h('div', { class: 'adv-form__when' },
    field('adv-date', 'Date', { type: 'date', value: nextDate(), required: true }),
    field('adv-time', 'Heure (Paris)', { type: 'time', value: '08:00', required: true })),
  field('adv-title', 'Titre (facultatif)', { maxlength: 80, placeholder: 'Le sapin de mamie' }),
  messageField('adv-message'),
  h('label', { class: 'check' }, h('input', { type: 'checkbox', role: 'switch', id: 'adv-notify', checked: true }), 'Prévenir par mail au déblocage'),
  btn);
  return h('details', { class: 'more', id: 'adv-new', ...(state.items.length ? {} : { open: true }) },
    h('summary', {}, 'Nouvelle case'), form);
}

function itemRow(it, approved) {
  const media = it.advent_media ?? [];
  const ups = state.uploads[it.id] ?? [];
  const opened = it.advent_openings?.[0]?.count ?? 0;
  const open = Date.parse(it.unlock_at) <= Date.now();
  const editing = state.dateEdit?.id === it.id;
  return h('li', { class: 'adv-admin__item' },
    h('h3', { class: 'adv-admin__head' },
      h('button', { type: 'button', class: 'adv-admin__when', id: `when-${it.id}`, 'aria-expanded': String(editing), 'aria-controls': `when-form-${it.id}`,
        onclick: () => toggleDate(it) },
      h('span', { class: 'adv-admin__pen', 'aria-hidden': 'true' }, '✎'),
      h('span', { class: 'adv-admin__date' }, caseName(it)),
      h('span', { class: 'adv-admin__cta' }, 'Changer la date')),
      it.title ? h('span', { class: 'adv-admin__title' }, it.title) : null),
    editing ? dateForm(it) : null,
    state.dateDone?.id === it.id ? h('p', { class: 'adv-admin__done' }, state.dateDone.text) : null,
    h('p', { class: 'hint' },
      open ? `Débloquée · ouverte par ${opened} participant${opened > 1 ? 's' : ''} sur ${approved}` : `Se débloque le ${whenLabel(it.unlock_at)}`,
      media.length || it.message ? '' : ' · vide : les participants la voient « bientôt remplie »'),
    it.message ? h('p', { class: 'adv-admin__msg' }, it.message) : null,
    mailLine(it),
    media.length ? h('ol', { class: 'adv-admin__media' }, media.map((m, i) => mediaRow(it, m, i, media.length))) : null,
    ups.length ? h('ul', { class: 'adv-admin__ups' }, ups.map((u) => h('li', {}, h('span', {}, u.name), u.bar, u.text))) : null,
    dropZone(it),
    h('details', { class: 'more' }, h('summary', {}, 'Modifier le titre ou le petit mot'), editForm(it)),
    armed('Supprimer la case', 'Confirmer : la case et ses médias', { class: 'btn small danger', id: `cdel-${it.id}` },
      (btn) => act('advent', btn, 'Suppression…', () => dropItem(it)), `case du ${caseName(it)}`));
}

// Mail « Une nouvelle surprise t'attend » de la case : interrupteur (enregistré tout de suite), où en
// est l'envoi, et un aperçu que seul l'organisateur reçoit.
function mailLine(it) {
  const preview = h('button', { type: 'button', class: 'btn small', id: `apercu-${it.id}`, 'aria-label': `M’envoyer un aperçu du mail : case du ${caseName(it)}`,
    onclick: (e) => act('advent', e.currentTarget, 'Envoi…', async () => {
      const { error } = await sb.functions.invoke('notify-advent', { body: { preview: it.id } });
      if (error) throw await fnError(error);
      return `Aperçu du mail de la case du ${caseName(it)} envoyé à ${ctx.user.email}.`;
    }) }, 'M’envoyer un aperçu');
  if (it.notified_at) {
    return h('div', { class: 'adv-admin__mail' }, h('p', { class: 'hint' }, `Mail envoyé aux participants le ${whenLabel(it.notified_at)}.`), preview);
  }
  const help = `notify-${it.id}-aide`;
  const text = mailNote(it);
  const sw = h('input', { type: 'checkbox', role: 'switch', id: `notify-${it.id}`, checked: it.notify, 'aria-describedby': help,
    onchange: () => {
      const on = sw.checked;
      act('advent', sw, '', async () => {
        await must(sb.from('advent_items').update({ notify: on }).eq('id', it.id));
        return on ? `Mail activé pour la case du ${caseName(it)}.` : `Pas de mail pour la case du ${caseName(it)}.`;
      });
    } });
  return h('div', { class: 'adv-admin__mail' },
    h('label', { class: 'check' }, sw, 'Prévenir par mail'),
    h('p', { class: 'hint', id: help }, text),
    preview);
}

function mediaRow(it, m, i, n) {
  const thumb = state.thumbs[m.kind === 'image' ? m.path : m.poster_path];
  const label = `${kindOf(m)} ${i + 1}`;
  const move = (dir) => (e) => moveMedia(it, i, dir, e.currentTarget);
  return h('li', {},
    thumb ? h('img', { class: 'adv-admin__thumb', src: thumb, alt: '', width: 56, height: 56, loading: 'lazy', decoding: 'async' })
      : h('span', { class: 'adv-admin__thumb adv-admin__thumb--none', 'aria-hidden': 'true' }, m.kind === 'video' ? '▶' : ''),
    h('span', { class: 'who' }, label, h('small', {}, megabytes(m.size))),
    h('span', { class: 'adv-admin__tools' },
      h('button', { type: 'button', class: 'btn small', id: `mup-${m.id}`, 'aria-label': `Monter : ${label}`, disabled: i === 0, onclick: move(-1) }, '↑'),
      h('button', { type: 'button', class: 'btn small', id: `mdown-${m.id}`, 'aria-label': `Descendre : ${label}`, disabled: i === n - 1, onclick: move(1) }, '↓'),
      armed('Retirer', 'Confirmer', { class: 'btn small danger', id: `mdel-${m.id}` },
        (btn) => act('advent', btn, 'Retrait…', async () => { await dropMedia(m); return `${label} retirée du ${dayLabel(it.unlock_at)}.`; }), label)));
}

function dropZone(it) {
  const input = h('input', { type: 'file', multiple: true, class: 'sr-only', id: `add-${it.id}`, accept: ACCEPT,
    'aria-label': `Ajouter des photos ou des vidéos : case du ${caseName(it)}`, onchange: () => {
      const files = [...input.files];
      input.value = '';
      sendFiles(it, files);
    } });
  const zone = h('div', { class: 'adv-drop' },
    h('p', {}, 'Glisse ici des photos et des vidéos, ou'), h('label', { class: 'btn small file' }, 'Choisir des fichiers', input));
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('is-over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('is-over');
    sendFiles(it, [...(e.dataTransfer?.files ?? [])]);
  });
  return zone;
}

// Ce qu'il advient du mail de la case : coupé, déjà parti, à sa date, ou tout de suite.
function mailNote(it) {
  if (!it.notify) return 'Pas de mail pour cette case.';
  if (it.notified_at) return `Mail déjà envoyé le ${whenLabel(it.notified_at)} : pas de nouveau mail.`;
  if (Date.parse(it.unlock_at) > Date.now()) return `Les participants recevront un mail le ${whenLabel(it.unlock_at)}.`;
  return it.message || it.advent_media?.length ? 'Le mail part dans les prochaines minutes.'
    : 'Le mail partira dès que la case aura un petit mot, une photo ou une vidéo.';
}

// ---------- Date d'une case ----------
// La date en tête de la case est un bouton : il ouvre ce formulaire, focus sur la date. Un changement
// que les participants verront (case débloquée qui redevient secrète, case fermée débloquée tout de
// suite) passe par une confirmation qui dit ce que devient le mail. Côté base, une case repoussée
// dans le futur est réarmée (trigger advent_items_relock) : son mail repart à la nouvelle date.

function toggleDate(it) {
  const open = state.dateEdit?.id !== it.id;
  state.dateEdit = open ? { id: it.id, ...isoToParis(it.unlock_at), confirm: null } : null;
  state.dateDone = null;
  paint('advent');
  document.getElementById(open ? `dt-date-${it.id}` : `when-${it.id}`)?.focus();
}

// Ce que voient les participants si la case passe à unlock, ou null si rien ne change pour eux.
function dateChange(it, unlock) {
  const now = Date.now();
  const wasOpen = Date.parse(it.unlock_at) <= now;
  if (wasOpen === Date.parse(unlock) <= now) return null;
  if (!wasOpen) {
    return { yes: 'Oui, la débloquer maintenant',
      text: `Le ${whenLabel(unlock)} est passé : la case se débloque tout de suite pour les participants. ${mailNote({ ...it, unlock_at: unlock })}` };
  }
  const again = it.notify && Boolean(it.notified_at);
  return { yes: again ? 'Oui, repousser et renvoyer le mail' : 'Oui, la repousser', noMail: again,
    text: `La case est déjà débloquée : repoussée au ${whenLabel(unlock)}, elle redevient secrète jusque-là. `
      + (!it.notify ? 'Pas de mail : il est coupé pour cette case.'
        : `Les participants recevront ${again ? 'à nouveau ' : ''}un mail le ${whenLabel(unlock)}.`) };
}

function dateForm(it) {
  const ed = state.dateEdit;
  const id = (k) => `dt-${k}-${it.id}`;
  // Saisie gardée d'un rafraîchissement à l'autre ; la modifier retire la confirmation en cours.
  const keep = (k) => (e) => {
    ed[k] = e.currentTarget.value;
    if (ed.confirm) { ed.confirm = null; paint('advent'); }
  };
  const btn = h('button', { type: 'submit', class: 'btn small', id: id('save') }, 'Enregistrer la date');
  const form = h('form', { class: 'adv-form adv-admin__date-form', id: `when-form-${it.id}`, novalidate: true, 'aria-label': `Date de la case du ${caseName(it)}`,
    onsubmit: (e) => {
      e.preventDefault();
      if (ed.confirm) return;
      const unlock = parisToIso(ed.date, ed.time);
      if (!unlock) return say(outs.advent, 'Choisis une date et une heure valides.', 'warn');
      if (Date.parse(unlock) === Date.parse(it.unlock_at)) return say(outs.advent, `La case reste au ${whenLabel(unlock)}.`);
      const change = dateChange(it, unlock);
      if (!change) return saveDate(it, unlock, btn);
      ed.confirm = { unlock, ...change };
      paint('advent');
      document.getElementById(id('confirm'))?.focus();
    } },
  h('div', { class: 'adv-form__when' },
    field(id('date'), 'Nouvelle date', { type: 'date', value: ed.date, required: true, oninput: keep('date') }),
    field(id('time'), 'Heure (Paris)', { type: 'time', value: ed.time, required: true, oninput: keep('time') })),
  ed.confirm ? dateConfirm(it, ed.confirm) : h('div', { class: 'actions' }, btn,
    h('button', { type: 'button', class: 'btn small', id: id('cancel'), onclick: () => toggleDate(it) }, 'Annuler')));
  return form;
}

function dateConfirm(it, c) {
  const id = (k) => `dt-${k}-${it.id}`;
  return h('div', { class: 'confirm', role: 'group', 'aria-labelledby': id('confirm') },
    h('p', { id: id('confirm'), tabindex: '-1' }, h('strong', {}, 'Changer la date ? '), c.text),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn small', id: id('yes'), onclick: (e) => saveDate(it, c.unlock, e.currentTarget) }, c.yes),
      c.noMail ? h('button', { type: 'button', class: 'btn small', id: id('nomail'), onclick: (e) => saveDate(it, c.unlock, e.currentTarget, false) }, 'Repousser sans mail') : null,
      h('button', { type: 'button', class: 'btn small', id: id('back'), onclick: () => {
        state.dateEdit.confirm = null; paint('advent'); document.getElementById(id('date'))?.focus();
      } }, 'Annuler')));
}

// Enregistre la date (et coupe le mail si notify = false), puis dit ce que devient la case et son
// mail, d'après la ligne relue après le trigger.
async function saveDate(it, unlock, btn, notify = it.notify) {
  await act('advent', btn, 'Enregistrement…', async () => {
    const row = await must(sb.from('advent_items').update({ unlock_at: unlock, notify }).eq('id', it.id)
      .select('unlock_at, notify, notified_at').single());
    state.dateEdit = null;
    const locked = Date.parse(row.unlock_at) > Date.now();
    const mail = locked && row.notify && it.notified_at ? `Les participants recevront à nouveau un mail le ${whenLabel(row.unlock_at)}.`
      : mailNote({ ...it, ...row });
    const text = `Case déplacée au ${whenLabel(row.unlock_at)} : ${locked ? 'elle se débloquera à cette date' : 'elle est débloquée'}. ${mail}`;
    state.dateDone = { id: it.id, text };
    return text;
  });
  document.getElementById(`when-${it.id}`)?.focus();
}

function editForm(it) {
  const id = (k) => `ed-${k}-${it.id}`;
  const btn = h('button', { type: 'submit', class: 'btn small', id: id('save') }, 'Enregistrer');
  const form = h('form', { class: 'adv-form', novalidate: true, onsubmit: (e) => {
    e.preventDefault();
    const title = clean(form[id('title')].value, 80) || null;
    const message = cleanText(form[id('message')].value, MESSAGE_MAX) || null;
    act('advent', btn, 'Enregistrement…', async () => {
      await must(sb.from('advent_items').update({ title, message }).eq('id', it.id));
      return `Case du ${caseName(it)} enregistrée : titre et petit mot à jour.`;
    });
  } },
  field(id('title'), 'Titre (facultatif)', { maxlength: 80, value: it.title ?? '' }),
  messageField(id('message'), it.message ?? ''),
  btn);
  return form;
}

async function moveMedia(it, i, dir, btn) {
  const ids = it.advent_media.map((m) => m.id);
  [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
  await act('advent', btn, '…', async () => {
    await must(sb.rpc('admin_reorder_media', { p_item_id: it.id, p_ids: ids }));
    return 'Ordre enregistré.';
  });
}

// Envoi de fichiers dans une case, un par un : photos allégées puis envoyées, vidéos en TUS avec
// leur affiche. Un fichier refusé n'arrête pas les suivants.
async function sendFiles(it, files) {
  if (!files.length) return;
  const ups = (state.uploads[it.id] ??= []);
  const jobs = files.map((file) => {
    const u = { name: file.name, bar: h('progress', { max: 100, 'aria-label': `Envoi de ${file.name}` }), text: h('span', { class: 'pct', 'aria-hidden': 'true' }, 'En attente') };
    ups.push(u);
    return { file, u };
  });
  paint('advent');
  say(outs.advent, `Envoi de ${files.length} fichier${files.length > 1 ? 's' : ''} dans la case du ${caseName(it)}…`);
  const errors = [];
  let sent = 0;
  for (const { file, u } of jobs) {
    const step = (text, f) => {
      u.text.textContent = text;
      if (f == null) u.bar.removeAttribute('value');
      else u.bar.value = Math.floor(f * 100);
    };
    try {
      await sendOne(it, file, step);
      sent++;
    } catch (err) {
      errors.push(err.code === 'app' ? err.message : `« ${file.name} » : ${message(err)}`);
    }
    ups.splice(ups.indexOf(u), 1);
  }
  if (!ups.length) delete state.uploads[it.id];
  try { await load(); } catch { /* la liste se mettra à jour au prochain chargement */ }
  paint();
  const done = sent ? `${sent} fichier${sent > 1 ? 's' : ''} ajouté${sent > 1 ? 's' : ''} à la case du ${caseName(it)}.` : '';
  say(outs.advent, [done, ...errors].filter(Boolean).join(' '), errors.length ? 'warn' : 'ok');
}

async function sendOne(it, file, step) {
  const kind = classify(file);
  if (kind.error) {
    if (kind.kind !== 'image' && /HandBrake/.test(kind.error)) handbrake.open = true;
    throw appError(kind.error);
  }
  const id = crypto.randomUUID();
  const bucket = sb.storage.from('videos');
  const stored = [];
  const put = async (path, blob, contentType) => {
    const { error } = await bucket.upload(path, blob, { contentType, upsert: false });
    if (error) throw error;
    stored.push(path);
  };
  try {
    let row;
    if (kind.kind === 'image') {
      step('Allègement…', null);
      const img = await compressImage(file, { heic: kind.heic });
      if (img.blob.size > MAX_VIDEO) throw appError(`« ${file.name} » reste trop lourde : 50 Mo au plus.`);
      const path = mediaPath(state.ev.id, it.id, id, img.mime);
      step('Envoi…', null);
      await put(path, img.blob, img.mime);
      row = { kind: 'image', path, width: img.width, height: img.height, size: img.blob.size, mime: img.mime };
    } else {
      step('Préparation…', null);
      const info = await videoInfo(file);
      const path = mediaPath(state.ev.id, it.id, id, kind.mime);
      await uploadVideo(file, path, kind.mime, (f) => step(`${Math.floor(f * 100)} %`, f));
      stored.push(path);
      let poster = null;
      if (info.poster) {
        poster = posterPath(state.ev.id, it.id, id);
        try { await put(poster, info.poster, 'image/jpeg'); } catch { poster = null; } // l'affiche est facultative
      }
      row = { kind: 'video', path, poster_path: poster, width: info.width, height: info.height, size: file.size, mime: kind.mime };
    }
    const position = Math.max(-1, ...it.advent_media.map((m) => m.position)) + 1;
    await must(sb.from('advent_media').insert({ id, item_id: it.id, event_id: state.ev.id, position, ...row }));
    it.advent_media.push({ id, position, ...row }); // rang suivant pour le fichier d'après
  } catch (err) {
    if (stored.length) await bucket.remove(stored);
    throw err;
  }
}

// Fichiers d'abord, lignes ensuite : un échec laisse la ligne, qu'on peut retirer à nouveau.
async function dropMedia(m) {
  const { error } = await sb.storage.from('videos').remove([m.path, m.poster_path].filter(Boolean));
  if (error) throw error;
  await must(sb.from('advent_media').delete().eq('id', m.id));
}

async function dropItem(it) {
  const bucket = sb.storage.from('videos');
  const folder = `${state.ev.id}/advent/${it.id}`;
  const { data: listed } = await bucket.list(folder, { limit: 1000 });
  const paths = new Set([
    ...it.advent_media.flatMap((m) => [m.path, m.poster_path]).filter(Boolean),
    ...(listed ?? []).map((o) => `${folder}/${o.name}`), // restes d'un envoi interrompu
  ]);
  if (paths.size) {
    const { error } = await bucket.remove([...paths]);
    if (error) throw error;
  }
  await must(sb.from('advent_items').delete().eq('id', it.id));
  return `Case du ${caseName(it)} supprimée.`;
}

// Un fichier lâché à côté d'une zone d'envoi ne doit pas remplacer la page.
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => e.preventDefault());

// Quitter la page pendant un envoi l'interromprait (il reprendra au prochain essai).
addEventListener('beforeunload', (e) => { if (Object.keys(state.uploads).length) e.preventDefault(); });

// En dernier : start() utilise les constantes ci-dessus.
if (ctx) await start();
