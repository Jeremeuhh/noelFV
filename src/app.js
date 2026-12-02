import { draw, DrawError } from './draw.js';
import { pack, unpack, randomId, newKeyPair, seal, open, lockLinks, unlockLink } from './crypto.js';
import { GROUP, APP_URL } from './config.js';
import { appsScript, mailSubject, mailText, videoInfo } from './mail.js';

// ---------- Outils ----------
const app = document.getElementById('app');
const BASE = location.origin + location.pathname;
const link = (kind, payload) => `${BASE}#${kind}=${payload}`;

// Construit un élément ; le texte passe toujours par des nœuds texte (jamais de HTML venu d'un lien).
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  return el;
}

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
  del: (k) => localStorage.removeItem(k),
  keys: (prefix) => Object.keys(localStorage).filter((k) => k.startsWith(prefix)),
};

// Les liens sont des entrées non fiables : on borne et on type tout ce qu'on en lit.
const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const cleanEv = (ev = {}) => ({
  title: clean(ev.title, 80) || 'Noël canadien',
  budget: clean(ev.budget, 40),
  date: /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(ev.date) ? ev.date : '',
  place: clean(ev.place, 120),
  msg: clean(ev.msg, 500),
});
const cleanNames = (a) => (Array.isArray(a) ? a.map((n) => clean(n, 40)).filter(Boolean).slice(0, 100) : []);
const info = (id, n, name) => `nc1|${id}|${n}|${name}`;

function readPayload(raw) {
  try { return unpack(raw); } catch { return null; }
}

function fmtDate(d) {
  if (!d) return '';
  const opts = d.includes('T') ? { dateStyle: 'full', timeStyle: 'short' } : { dateStyle: 'full' };
  return new Date(d).toLocaleString('fr-FR', opts);
}

function eventInfo(ev) {
  const rows = [['Budget', ev.budget], ['Quand', fmtDate(ev.date)], ['Où', ev.place]].filter(([, v]) => v);
  return h('div', { class: 'event' },
    rows.length ? h('dl', {}, rows.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])) : null,
    ev.msg ? h('p', { class: 'msg' }, ev.msg) : null);
}

function status(text = '', tone = '') {
  return h('p', { class: `status ${tone}`, role: 'status', 'aria-live': 'polite' }, text);
}

async function copy(text, out, done = 'Lien copié.') {
  try { await navigator.clipboard.writeText(text); out.textContent = done; }
  catch { out.textContent = 'Copie impossible : sélectionne le lien et copie-le à la main.'; }
}

// Bouton occupé pendant une opération asynchrone (annoncé aux lecteurs d'écran).
async function busy(btn, label, fn) {
  const old = btn?.textContent;
  if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = label; }
  try { return await fn(); } finally {
    if (btn?.isConnected) { btn.disabled = false; btn.removeAttribute('aria-busy'); btn.textContent = old; }
  }
}

// Lien + boutons de partage. Réservé aux liens publics (ils ne contiennent aucun secret).
function shareBox(id, label, url, text, subject) {
  const out = status();
  const full = `${text}\n${url}`;
  return h('div', { class: 'share' },
    h('label', { for: id }, label),
    h('input', { id, type: 'text', readonly: true, value: url, onfocus: (e) => e.target.select() }),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => copy(url, out) }, 'Copier'),
      navigator.share ? h('button', { type: 'button', class: 'btn', onclick: () => navigator.share({ title: subject, text, url }).catch(() => {}) }, 'Partager…') : null,
      h('a', { class: 'btn', href: `https://wa.me/?text=${encodeURIComponent(full)}`, target: '_blank', rel: 'noopener noreferrer' }, 'WhatsApp'),
      h('a', { class: 'btn', href: `sms:?&body=${encodeURIComponent(full)}` }, 'SMS'),
      h('a', { class: 'btn', href: `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(full)}` }, 'E-mail')),
    out);
}

function render(title, ...content) {
  const focused = document.activeElement?.id;
  const withGroup = title.includes(GROUP);
  app.replaceChildren(...[
    withGroup ? null : h('p', { class: 'kicker' }, `Les ${GROUP}`),
    h('h1', { id: 'titre', tabindex: '-1' }, title),
    ...content].flat(Infinity).filter(Boolean));
  document.title = withGroup ? title : `${title} · ${GROUP}`;
  const again = focused && document.getElementById(focused);
  (again || app.querySelector('h1')).focus({ preventScroll: !!again });
}

// ---------- Accueil ----------
function home(notice) {
  const orgs = store.keys('nc:org:').map((k) => store.get(k)).filter(Boolean);
  render(`Le Noël canadien des ${GROUP}`,
    notice ? status(notice, 'ok') : null,
    h('p', { class: 'lead' }, 'Chacun tire au sort quelqu’un et lui offre un cadeau. Ici, personne ne voit le tirage des autres, pas même celui qui l’organise.'),
    h('ol', { class: 'steps' },
      h('li', {}, h('strong', {}, 'Tu crées le Noël'), ' : les prénoms, les e-mails, une vidéo pour chacun, et les couples qui ne doivent pas se tirer.'),
      h('li', {}, h('strong', {}, 'Tu lances le tirage'), ' sans voir le résultat.'),
      h('li', {}, h('strong', {}, 'Chacun reçoit un mail perso'), ' avec sa vidéo et un paquet cadeau à ouvrir.')),
    h('button', { type: 'button', class: 'btn primary', onclick: () => createOrg('mail') }, 'Créer un Noël canadien'),
    h('div', { class: 'alt' },
      h('button', { type: 'button', class: 'btn', onclick: () => createOrg('cles') }, 'Créer en mode sans confiance'),
      h('p', { class: 'hint' }, 'Chacun crée sa propre clé sur son téléphone et te renvoie un code. Une étape de plus pour tout le monde, mais même toi, tu ne pourras rien voir.')),
    orgs.length ? h('section', { 'aria-labelledby': 'mes' },
      h('h2', { id: 'mes' }, 'Tes Noëls sur cet appareil'),
      h('ul', { class: 'list' }, orgs.map((o) => h('li', {},
        h('a', { href: `#org=${o.id}` }, o.ev.title),
        h('span', { class: 'muted' }, ` · ${o.people.length} participants${o.drawNo ? ` · tirage n°${o.drawNo} fait` : ''}`))))) : null,
    h('details', { class: 'card' },
      h('summary', {}, 'Comment le secret est-il protégé ?'),
      h('p', {}, h('strong', {}, 'Envoi par mail. '), 'L’appli tire au sort dans ton navigateur et chiffre chaque résultat dans un lien personnel. Tu ne vois rien à l’écran, mais les liens passent par ton Google Sheet et ta boîte mail : ça repose sur ta parole.'),
      h('p', {}, h('strong', {}, 'Mode sans confiance. '), 'Chaque participant crée une clé secrète dans son navigateur et ne t’envoie que sa moitié publique, qui sert à chiffrer un message pour lui mais pas à le relire. Même toi, tu ne peux pas tricher.'),
      h('p', {}, 'Dans les deux cas : pas de serveur, pas de compte, et un lien de tirage n’est jamais envoyé à un serveur.')));
}

const blank = () => ({ name: '', foyer: '', email: '', video: '', wish: '' });

function createOrg(mode) {
  const o = {
    id: randomId(), mode, ev: cleanEv({ title: `Le Noël canadien des ${GROUP}` }),
    people: [blank(), blank(), blank()],
    excl: [], codes: {}, drawNo: 0, results: '', drawnFor: '',
  };
  store.set(`nc:org:${o.id}`, o);
  location.hash = `org=${o.id}`;
}

// ---------- Organisateur ----------
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const names = (o) => o.people.map((p) => p.name.trim()).filter(Boolean);

function orgProblems(o) {
  const n = names(o);
  const dup = n.find((x, i) => n.findIndex((y) => y.toLocaleLowerCase('fr') === x.toLocaleLowerCase('fr')) !== i);
  if (dup) return `Le prénom « ${dup} » apparaît deux fois : ajoute une initiale pour les distinguer.`;
  if (n.length < 3) return 'Il faut au moins 3 participants.';
  if (o.mode !== 'mail') return '';
  const people = o.people.filter((p) => p.name.trim());
  const noMail = people.find((p) => !EMAIL.test(p.email || ''));
  if (noMail) return `Il manque une adresse e-mail valide pour ${noMail.name}.`;
  const twin = people.find((p, i) => people.findIndex((q) => q.email.toLowerCase() === p.email.toLowerCase()) !== i);
  if (twin) return `${twin.name} a la même adresse qu’une autre personne : chacun verrait le tirage de l’autre.`;
  const badVideo = people.find((p) => p.video && !videoInfo(p.video));
  if (badVideo) return `Le lien vidéo de ${badVideo.name} doit commencer par https://.`;
  return '';
}

// Exclusions orientées [donneur, destinataire] par indices : foyers (dans les deux sens) + exclusions ajoutées.
function exclusionIndices(o) {
  const n = names(o), out = [];
  const people = o.people.filter((p) => p.name.trim());
  people.forEach((a, i) => people.forEach((b, j) => {
    const f = a.foyer.trim().toLocaleLowerCase('fr');
    if (i !== j && f && f === b.foyer.trim().toLocaleLowerCase('fr')) out.push([i, j]);
  }));
  for (const [g, r] of o.excl) if (n.includes(g) && n.includes(r)) out.push([n.indexOf(g), n.indexOf(r)]);
  return out;
}

const exclPick = {}; // choix en cours dans le formulaire d'exclusion, gardé entre deux réaffichages

function orgView(id, notice) {
  const key = `nc:org:${id}`;
  const o = store.get(key);
  if (!o) return home('Ce Noël n’existe pas sur cet appareil : seul le navigateur qui l’a créé peut l’organiser.');
  const mail = o.mode === 'mail';
  const save = () => store.set(key, o);
  const rerender = () => { save(); orgView(id); };
  // Après la sortie d'un champ : on attend que le focus ait rejoint le champ suivant avant de redessiner.
  const later = () => { save(); setTimeout(() => orgView(id)); };
  const n = names(o);
  const problem = orgProblems(o);
  const joinUrl = link('j', pack({ v: 1, id, ev: o.ev, names: n }));
  const missing = n.filter((x) => !o.codes[x]);

  // 1. Infos
  const field = (fid, label, prop, attrs = {}) => h('div', { class: 'field' },
    h('label', { for: fid }, label),
    h(attrs.textarea ? 'textarea' : 'input', { id: fid, value: o.ev[prop], ...attrs, textarea: null,
      oninput: (e) => { o.ev[prop] = e.target.value; save(); },
      onchange: (e) => { o.ev = cleanEv({ ...o.ev, [prop]: e.target.value }); later(); } }));
  const infos = h('section', { class: 'card', 'aria-labelledby': 's1' },
    h('h2', { id: 's1' }, h('span', { class: 'num' }, '1'), 'Les infos'),
    field('ev-title', 'Nom de l’événement', 'title', { maxlength: 80, autocomplete: 'off' }),
    h('div', { class: 'grid' },
      field('ev-budget', 'Budget par cadeau', 'budget', { maxlength: 40, placeholder: 'ex. 20 €', autocomplete: 'off' }),
      field('ev-date', 'Date de l’échange', 'date', { type: 'datetime-local' })),
    field('ev-place', 'Lieu', 'place', { maxlength: 120, placeholder: 'ex. chez Chloé', autocomplete: 'off' }),
    field('ev-msg', 'Un mot pour le groupe (facultatif)', 'msg', { textarea: true, maxlength: 500, rows: 2 }));

  // 2. Participants
  const foyers = [...new Set(o.people.map((p) => p.foyer.trim()).filter(Boolean))];
  const rename = (p, value) => {
    const old = p.name.trim(), now = clean(value, 40);
    if (old === now) return;
    delete o.codes[old]; // le code est lié au prénom choisi à l'inscription
    o.excl = o.excl.map((pair) => pair.map((x) => (x === old ? now : x)));
    p.name = now;
  };
  const people = h('section', { class: 'card', 'aria-labelledby': 's2' },
    h('h2', { id: 's2' }, h('span', { class: 'num' }, '2'), 'Les participants'),
    h('p', { class: 'hint', id: 'foyer-aide' }, 'Donne le même nom de foyer à ceux qui ne doivent pas se tirer entre eux (un couple, des colocs, une famille). Sinon, laisse vide.'),
    h('datalist', { id: 'foyers' }, foyers.map((f) => h('option', { value: f }))),
    h('ul', { class: `people${mail ? ' mail' : ''}` }, o.people.map((p, i) => h('li', { role: 'group', 'aria-label': `Participant ${i + 1}` },
      h('div', { class: 'field' },
        h('label', { for: `p-name-${i}` }, `Prénom ${i + 1}`),
        h('input', { id: `p-name-${i}`, value: p.name, maxlength: 40, autocomplete: 'off', onchange: (e) => { rename(p, e.target.value); later(); } })),
      h('div', { class: 'field' },
        h('label', { for: `p-foyer-${i}` }, 'Foyer'),
        h('input', { id: `p-foyer-${i}`, value: p.foyer, maxlength: 40, list: 'foyers', autocomplete: 'off', 'aria-describedby': 'foyer-aide', onchange: (e) => { p.foyer = clean(e.target.value, 40); later(); } })),
      h('button', { type: 'button', id: `p-del-${i}`, class: 'btn icon', 'aria-label': `Retirer ${p.name || `le participant ${i + 1}`}`,
        onclick: () => { rename(p, ''); o.people.splice(i, 1); rerender(); } }, '✕'),
      mail ? [
        h('div', { class: 'field wide' },
          h('label', { for: `p-email-${i}` }, 'E-mail'),
          h('input', { id: `p-email-${i}`, type: 'email', value: p.email || '', maxlength: 120, autocomplete: 'off', onchange: (e) => { p.email = clean(e.target.value, 120); later(); } })),
        h('div', { class: 'field wide' },
          h('label', { for: `p-video-${i}` }, 'Lien de sa vidéo (YouTube ou Drive)'),
          h('input', { id: `p-video-${i}`, type: 'url', value: p.video || '', maxlength: 300, placeholder: 'https://youtu.be/…', autocomplete: 'off', onchange: (e) => { p.video = clean(e.target.value, 300); later(); } })),
        h('div', { class: 'field wide' },
          h('label', { for: `p-wish-${i}` }, 'Ses envies (facultatif, montrées à qui le tire)'),
          h('textarea', { id: `p-wish-${i}`, rows: 2, maxlength: 300, value: p.wish || '', onchange: (e) => { p.wish = clean(e.target.value, 300); later(); } })),
      ] : null))),
    h('button', { type: 'button', id: 'add-person', class: 'btn', onclick: () => {
      o.people.push(blank()); save(); orgView(id);
      document.getElementById(`p-name-${o.people.length - 1}`)?.focus();
    } }, '+ Ajouter un participant'),
    problem ? status(problem, 'warn') : null);

  // 3. Exclusions supplémentaires
  const options = (sel) => n.map((x) => h('option', { value: x, selected: x === sel }, x));
  const keep = (k, fallback) => (n.includes(exclPick[k]) ? exclPick[k] : fallback);
  const exclForm = h('form', { class: 'excl-form', onsubmit: (e) => {
    e.preventDefault();
    const g = e.target.giver.value, r = e.target.receiver.value;
    if (g === r) return;
    const add = (a, b) => { if (!o.excl.some(([x, y]) => x === a && y === b)) o.excl.push([a, b]); };
    add(g, r);
    if (e.target.both.checked) add(r, g);
    rerender();
  } },
  h('div', { class: 'grid' },
    h('div', { class: 'field' }, h('label', { for: 'x-giver' }, 'Cette personne…'), h('select', { id: 'x-giver', name: 'giver', onchange: (e) => { exclPick.g = e.target.value; } }, options(keep('g', n[0])))),
    h('div', { class: 'field' }, h('label', { for: 'x-receiver' }, '…n’offre pas à'), h('select', { id: 'x-receiver', name: 'receiver', onchange: (e) => { exclPick.r = e.target.value; } }, options(keep('r', n[1]))))),
  h('div', { class: 'check' }, h('input', { type: 'checkbox', id: 'x-both', name: 'both', checked: true }), h('label', { for: 'x-both' }, 'Dans les deux sens')),
  h('button', { type: 'submit', class: 'btn', id: 'x-add' }, 'Ajouter l’exclusion'));
  const excl = h('section', { class: 'card', 'aria-labelledby': 's3' },
    h('h2', { id: 's3' }, h('span', { class: 'num' }, '3'), 'Exclusions'),
    h('p', { class: 'hint' }, 'En plus des foyers. Pratique pour ne pas retomber sur la même personne que l’an dernier.'),
    n.length >= 2 ? exclForm : h('p', { class: 'muted' }, 'Ajoute d’abord des participants.'),
    o.excl.length ? h('ul', { class: 'list', 'aria-label': 'Exclusions ajoutées' }, o.excl.map(([g, r], i) => h('li', {},
      `${g} n’offre pas à ${r} `,
      h('button', { type: 'button', id: `x-del-${i}`, class: 'btn small', 'aria-label': `Supprimer : ${g} n’offre pas à ${r}`, onclick: () => { o.excl.splice(i, 1); rerender(); } }, 'Supprimer')))) : null);

  // 4. Inscriptions
  const pasteOut = status(notice || '', notice ? 'ok' : '');
  const inscriptions = h('section', { class: 'card', 'aria-labelledby': 's4' },
    h('h2', { id: 's4' }, h('span', { class: 'num' }, '4'), 'Les inscriptions'),
    problem ? h('p', { class: 'muted' }, 'Complète la liste des participants pour obtenir le lien d’inscription.') : [
      h('p', { class: 'hint' }, 'Envoie ce lien au groupe. Chacun choisit son prénom sur son téléphone et te renvoie un lien-code. Si tu participes, inscris-toi aussi avec ce lien.'),
      shareBox('join-link', 'Lien d’inscription', joinUrl, `🎁 ${o.ev.title} : inscris-toi ici, puis renvoie-moi ton lien-code.`, o.ev.title),
      h('h3', {}, `Codes reçus : ${n.length - missing.length} / ${n.length}`),
      h('ul', { class: 'roster' }, n.map((x) => h('li', { class: o.codes[x] ? 'in' : '' },
        h('span', { 'aria-hidden': 'true' }, o.codes[x] ? '✓' : '…'), ` ${x} `,
        h('span', { class: 'muted' }, o.codes[x] ? 'inscrit·e' : 'en attente')))),
      h('form', { onsubmit: (e) => {
        e.preventDefault();
        const found = [...e.target.paste.value.matchAll(/#r=([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
        pasteOut.textContent = addCodes(o, found).join(' ') || 'Aucun lien-code trouvé dans ce texte.';
        save(); orgView(id, pasteOut.textContent);
      } },
      h('div', { class: 'field' },
        h('label', { for: 'paste' }, 'Colle ici les messages reçus'),
        h('textarea', { id: 'paste', name: 'paste', rows: 3, placeholder: 'Un ou plusieurs liens-codes, au milieu de n’importe quel texte' })),
      h('button', { type: 'submit', class: 'btn', id: 'paste-add' }, 'Ajouter les codes')),
      pasteOut]);

  // 5. Tirage
  const drawOut = status();
  const stale = o.drawNo && o.drawnFor !== JSON.stringify(n);
  const tirage = h('section', { class: 'card', 'aria-labelledby': 's5' },
    h('h2', { id: 's5' }, h('span', { class: 'num' }, '5'), 'Le tirage'),
    h('p', { class: 'hint' }, 'Tu ne verras pas le résultat ici : il est chiffré pour chacun, puis l’appli l’oublie.'),
    h('button', { type: 'button', id: 'draw', class: 'btn primary', disabled: !!problem || missing.length > 0,
      onclick: (e) => busy(e.currentTarget, 'Tirage en cours…', () => runDraw(o, drawOut)).then((ok) => ok && rerender()) },
    o.drawNo ? 'Refaire le tirage' : 'Lancer le tirage'),
    missing.length && !problem ? h('p', { class: 'muted' }, `En attente de : ${missing.join(', ')}.`) : null,
    drawOut,
    stale ? status('Les participants ont changé depuis le dernier tirage : refais le tirage.', 'warn') : null,
    o.results && !stale ? [
      h('p', { class: 'ok-box' }, `C’est tiré (tirage n°${o.drawNo})${o.mutual ? ' (avec ces exclusions, deux personnes s’offrent forcément un cadeau l’une à l’autre)' : ''}. Envoie ce lien à tout le groupe : chacun n’y verra que la personne à qui il offre.`),
      o.drawNo > 1 ? h('p', { class: 'warn' }, `Préviens le groupe que ce tirage n°${o.drawNo} annule les précédents.`) : null,
      shareBox('results-link', 'Lien du tirage', o.results, `🎄 Le tirage de ${o.ev.title} est fait ! Ouvre ce lien sur le téléphone qui t’a servi à t’inscrire.`, o.ev.title),
    ] : null);

  const del = h('button', { type: 'button', class: 'btn danger', onclick: () => {
    if (confirm('Supprimer ce Noël de cet appareil ? Les liens déjà envoyés marcheront toujours.')) { store.del(key); location.hash = ''; }
  } }, 'Supprimer ce Noël de cet appareil');

  const mode = h('p', { class: 'muted mode' }, mail ? 'Envoi par mail' : 'Mode sans confiance');
  render(o.ev.title, mode, infos, people, excl, mail ? mailSection(o, problem, rerender) : [inscriptions, tirage], del);
}

// ---------- Mode envoi par mail ----------
// Liens du dernier tirage : en mémoire seulement, jamais affichés ni enregistrés.
let links = null;

const appUrl = () => (APP_URL ? APP_URL.replace(/\/?$/, '/') : new URL('./', location.href).href);
const mailCfg = (o) => ({
  title: o.ev.title, group: GROUP, quand: fmtDate(o.ev.date), place: o.ev.place, budget: o.ev.budget, msg: o.ev.msg,
  appUrl: appUrl(), expediteur: `Le Père Noël des ${GROUP}`, effacerLiens: true,
});
const HEAD = ['prenom', 'email', 'video', 'lien', 'envoye'];
const table = (rows) => [HEAD, ...rows.map((r) => [r.prenom, r.email, r.video, r.lien, ''])];
const tsv = (rows) => table(rows).map((r) => r.map((c) => String(c).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
const csv = (rows) => table(rows).map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');

function download(name, text, type) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function mailSection(o, problem, rerender) {
  const out = status(), exportOut = status();
  const local = /^(localhost|127\.|\[::1\])/.test(new URL(appUrl()).hostname);
  const stale = o.drawNo && o.drawnFor !== JSON.stringify(names(o));
  const mine = links?.id === o.id && links.no === o.drawNo && !stale ? links : null;
  const cfg = mailCfg(o);
  return h('section', { class: 'card', 'aria-labelledby': 's4' },
    h('h2', { id: 's4' }, h('span', { class: 'num' }, '4'), 'Tirage et envoi'),
    h('p', { class: 'hint' }, 'Chacun reçoit un mail perso avec sa vidéo et un paquet cadeau à ouvrir. Tu ne vois aucun résultat ici, et les liens ne s’affichent jamais : tu les exportes directement vers Google Sheets.'),
    local ? status('L’appli tourne sur ton ordinateur : les liens des mails ne marcheraient que chez toi. Publie-la d’abord sur GitHub Pages, ou indique son adresse publique dans src/config.js (APP_URL).', 'warn') : null,
    h('button', { type: 'button', id: 'draw', class: 'btn primary', disabled: !!problem,
      onclick: (e) => busy(e.currentTarget, 'Tirage en cours…', () => runMailDraw(o, out)).then((ok) => ok && rerender()) },
    o.drawNo ? 'Refaire le tirage' : 'Lancer le tirage'),
    out,
    stale ? status('Les participants ont changé depuis le dernier tirage : refais le tirage.', 'warn') : null,
    mine ? [
      h('p', { class: 'ok-box' }, `C’est tiré (tirage n°${mine.no})${o.mutual ? ', avec un échange croisé inévitable vu les exclusions' : ''}. Exporte maintenant : les liens ne sont gardés nulle part, et si tu recharges la page il faudra refaire le tirage.`),
      mine.no > 1 ? h('p', { class: 'warn' }, `Ce tirage n°${mine.no} remplace le précédent. Si des mails sont déjà partis, préviens tout le monde : les anciens liens s’ouvrent encore.`) : null,
      h('h3', {}, 'Envoi avec Gmail (conseillé)'),
      h('ol', { class: 'howto' },
        h('li', {}, 'Copie les lignes et colle-les dans la case A1 d’un Google Sheet vide.',
          h('div', { class: 'actions' },
            h('button', { type: 'button', class: 'btn', id: 'copy-sheet', onclick: () => copy(tsv(mine.rows), exportOut, 'Lignes copiées : colle-les en A1 du Sheet.') }, 'Copier pour Google Sheets'),
            h('button', { type: 'button', class: 'btn', onclick: () => download('noel-canadien.csv', csv(mine.rows), 'text/csv') }, 'Télécharger le CSV'))),
        h('li', {}, 'Dans le Sheet, ouvre Extensions › Apps Script, remplace tout par le script, puis enregistre.',
          h('div', { class: 'actions' },
            h('button', { type: 'button', class: 'btn', id: 'copy-script', onclick: () => copy(appsScript(cfg), exportOut, 'Script copié.') }, 'Copier le script'),
            h('button', { type: 'button', class: 'btn', onclick: () => download('publipostage.gs', appsScript(cfg), 'text/plain') }, 'Télécharger le script'))),
        h('li', {}, 'Choisis ', h('code', {}, 'envoyerTest'), ' puis Exécuter. Tu reçois un mail d’essai au nom de Rudolph, un participant fictif. Google te demande ton accord la première fois.'),
        h('li', {}, 'Choisis ', h('code', {}, 'envoyerTout'), ' puis Exécuter. Chacun reçoit son mail, la colonne « envoye » se remplit et les liens sont effacés du Sheet.')),
      exportOut,
      h('h3', {}, 'Ou un par un, depuis ta messagerie'),
      h('p', { class: 'hint' }, 'Chaque bouton ouvre un mail déjà rempli, en texte simple.'),
      h('div', { class: 'actions' }, mine.rows.map((r) => h('button', { type: 'button', class: 'btn',
        onclick: () => { location.href = `mailto:${encodeURIComponent(r.email)}?subject=${encodeURIComponent(mailSubject(cfg))}&body=${encodeURIComponent(mailText(r, cfg))}`; } },
      `Écrire à ${r.prenom}`))),
    ] : (o.drawNo && !stale ? h('p', { class: 'muted' }, `Tirage n°${o.drawNo} fait. Les liens ne sont pas gardés : pour les exporter de nouveau, refais le tirage.`) : null),
    h('div', { class: 'trust' },
      h('h3', {}, 'À savoir'),
      h('p', {}, 'Tu ne vois aucun tirage à l’écran. Mais les liens passent par ton Google Sheet et restent dans tes « Envoyés » : en cliquant dessus, tu pourrais tricher. Ce mode repose donc sur la confiance.'),
      h('p', {}, 'Pour une vraie garantie, crée plutôt un Noël en mode sans confiance : chacun fabrique sa clé sur son téléphone, et même toi, tu ne peux rien lire.')));
}

async function runMailDraw(o, out) {
  const people = o.people.filter((p) => p.name.trim());
  const n = people.map((p) => p.name.trim());
  let res;
  await new Promise((r) => setTimeout(r, 30)); // laisse s'afficher « Tirage en cours… »
  try {
    res = draw(n, exclusionIndices(o));
  } catch (e) {
    out.textContent = e instanceof DrawError ? e.message : 'Le tirage a planté. Réessaie.';
    out.className = 'status warn';
    return false;
  }
  const no = (o.drawNo || 0) + 1;
  const tokens = await lockLinks(people.map((p, i) => ({
    v: 1, id: o.id, n: no, g: n[i], to: n[res.to[i]], w: people[res.to[i]].wish || '', vid: p.video || '', ev: o.ev,
  })));
  const { mutual } = res;
  res = null; // le tirage en clair n'est conservé nulle part
  const base = appUrl();
  links = { id: o.id, no, rows: people.map((p, i) => ({ prenom: n[i], email: p.email, video: p.video || '', lien: `${base}#c=${tokens[i]}` })) };
  Object.assign(o, { drawNo: no, drawnFor: JSON.stringify(n), mutual });
  return true;
}

// Ajoute des liens-codes à l'événement ; renvoie des messages lisibles.
function addCodes(o, raws) {
  const n = names(o), msgs = [];
  let added = 0;
  for (const raw of raws) {
    const c = readPayload(raw);
    if (!c || c.id !== o.id) { msgs.push('Un code appartient à un autre Noël : ignoré.'); continue; }
    const name = clean(c.n, 40);
    if (!n.includes(name)) { msgs.push(`« ${name} » n’est pas dans la liste : ignoré.`); continue; }
    if (typeof c.k !== 'string' || !/^[A-Za-z0-9_-]{80,100}$/.test(c.k)) { msgs.push(`Code de ${name} illisible : ignoré.`); continue; }
    if (o.codes[name] && o.codes[name].k !== c.k) msgs.push(`${name} avait déjà un code : le plus récent le remplace.`);
    o.codes[name] = { k: c.k, w: clean(c.w, 300) };
    added++;
  }
  return [`${added} code${added > 1 ? 's' : ''} ajouté${added > 1 ? 's' : ''}.`, ...msgs];
}

async function runDraw(o, out) {
  const n = names(o);
  let res;
  await new Promise((r) => setTimeout(r, 30)); // laisse s'afficher « Tirage en cours… »
  try {
    res = draw(n, exclusionIndices(o));
  } catch (e) {
    out.textContent = e instanceof DrawError ? e.message : 'Le tirage a planté. Réessaie.';
    out.className = 'status warn';
    return false;
  }
  const no = (o.drawNo || 0) + 1;
  const { eph, cts } = await seal(n.map((giver, i) => ({
    pub: o.codes[giver].k,
    info: info(o.id, no, giver),
    data: { to: n[res.to[i]], w: o.codes[n[res.to[i]]].w },
  })));
  const { mutual } = res;
  res = null; // le tirage en clair n'est conservé nulle part
  const bundle = { v: 1, id: o.id, n: no, at: new Date().toISOString(), ev: o.ev, e: eph, r: Object.fromEntries(n.map((g, i) => [g, cts[i]])) };
  Object.assign(o, { drawNo: no, results: link('t', pack(bundle)), drawnFor: JSON.stringify(n), mutual });
  return true;
}

// ---------- Participant : inscription ----------
const myKeys = (id) => store.keys(`nc:key:${id}:`).map((k) => ({ name: k.slice(`nc:key:${id}:`.length), ...store.get(k) }));
const replyUrl = (id, k) => link('r', pack({ v: 1, id, n: k.name, k: k.pub, w: k.w }));

async function joinView(raw) {
  const j = readPayload(raw);
  if (!j || typeof j.id !== 'string') return home('Ce lien d’inscription est incomplet. Demande-le à nouveau à l’organisateur.');
  const ev = cleanEv(j.ev), list = cleanNames(j.names), id = clean(j.id, 20);
  const mine = myKeys(id);

  const form = h('form', { class: mine.length ? '' : 'card', onsubmit: async (e) => {
    e.preventDefault();
    const name = e.target.who.value;
    if (!list.includes(name)) return;
    const prev = store.get(`nc:key:${id}:${name}`);
    if (prev && !confirm(`${name} est déjà inscrit·e sur cet appareil. Créer un nouveau code ? Il faudra renvoyer le nouveau lien-code à l’organisateur.`)) return;
    const kp = await busy(e.submitter, 'Création de ta clé…', newKeyPair);
    store.set(`nc:key:${id}:${name}`, { ...kp, w: clean(e.target.wish.value, 300) });
    joinView(raw);
  } },
  h('h2', {}, 'Je m’inscris'),
  h('div', { class: 'field' },
    h('label', { for: 'who' }, 'Qui es-tu ?'),
    h('select', { id: 'who', name: 'who', required: true },
      h('option', { value: '' }, 'Choisis ton prénom'),
      list.map((x) => h('option', { value: x }, x)))),
  h('div', { class: 'field' },
    h('label', { for: 'wish' }, 'Ta liste d’envies (facultatif)'),
    h('textarea', { id: 'wish', name: 'wish', rows: 3, maxlength: 300, 'aria-describedby': 'wish-aide', placeholder: 'ex. un polar, du thé, des chaussettes rigolotes' }),
    h('p', { class: 'hint', id: 'wish-aide' }, 'Seule la personne qui te tirera la verra… et l’organisateur, qui la transmet.')),
  h('button', { type: 'submit', class: 'btn primary', id: 'join' }, 'Créer mon code'));

  render(ev.title,
    h('p', { class: 'lead' }, 'On fait un Noël canadien : chacun tire quelqu’un au sort et lui offre un cadeau.'),
    eventInfo(ev),
    mine.map((k, i) => h('section', { class: 'card done', 'aria-label': `Inscription de ${k.name}` },
      h('h2', {}, `C’est fait, ${k.name} !`),
      h('p', {}, 'Ta clé secrète est rangée dans ce navigateur. Envoie maintenant ce lien-code à l’organisateur. Il ne dévoile rien, tu peux même le poster dans le groupe.'),
      shareBox(`reply-${i}`, 'Ton lien-code', replyUrl(id, k), `Mon code pour ${ev.title} :`, ev.title),
      backupBox(id, k))),
    mine.length ? h('details', { class: 'card more' },
      h('summary', {}, 'Inscrire une autre personne sur cet appareil'),
      h('p', { class: 'hint' }, 'Seulement pour quelqu’un qui n’a pas de téléphone. Sa clé restera ici, donc tu pourras voir qui il a tiré.'),
      form) : form);
}

// Clé de secours : secrète, donc pas de bouton de partage, seulement la copie.
function backupBox(id, k) {
  const out = status();
  const url = link('k', pack({ v: 1, id, n: k.name, priv: k.priv, pub: k.pub, w: k.w }));
  return h('details', { class: 'backup' },
    h('summary', {}, 'Ma clé de secours (si je change de téléphone)'),
    h('p', {}, 'Si tu vides ton navigateur ou changes de téléphone, ce lien te rend ta clé. Garde-le pour toi, dans tes notes ou ton gestionnaire de mots de passe : avec lui, n’importe qui peut voir qui tu as tiré.'),
    h('button', { type: 'button', class: 'btn', onclick: () => copy(url, out) }, 'Copier ma clé de secours'),
    out);
}

function restoreView(raw) {
  history.replaceState(null, '', BASE); // retire la clé de la barre d'adresse et de l'historique
  const k = readPayload(raw);
  const name = clean(k?.n, 40), id = clean(k?.id, 20);
  if (!name || !id || !k.priv?.d || typeof k.pub !== 'string') return home('Cette clé de secours est illisible.');
  store.set(`nc:key:${id}:${name}`, { priv: k.priv, pub: k.pub, w: clean(k.w, 300) });
  home(`Clé de ${name} restaurée sur cet appareil. Ouvre maintenant le lien du tirage.`);
}

// ---------- Ajout d'un lien-code ouvert par l'organisateur ----------
function replyView(raw) {
  const c = readPayload(raw);
  const o = c && store.get(`nc:org:${clean(c.id, 20)}`);
  if (!o) {
    return render('Lien-code', h('p', { class: 'card' }, 'Ce lien-code est pour l’organisateur. Il doit l’ouvrir sur l’appareil qui a créé le Noël, ou le coller dans sa page.'));
  }
  const msgs = addCodes(o, [raw]);
  store.set(`nc:org:${o.id}`, o);
  history.replaceState(null, '', `#org=${o.id}`);
  orgView(o.id, msgs.join(' '));
}

// ---------- Participant : découverte ----------
function ics(ev, id) {
  const esc = (s) => s.replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n');
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const d = ev.date.replace(/[-:]/g, '');
  const start = ev.date.includes('T') ? `DTSTART:${d}00` : `DTSTART;VALUE=DATE:${d}`;
  // Le prénom tiré n'est pas mis dans l'agenda : les agendas sont souvent partagés.
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Noel canadien//FR', 'BEGIN:VEVENT',
    `UID:${id}@noel-canadien`, `DTSTAMP:${stamp}`, start, `SUMMARY:${esc(ev.title)}`,
    ev.place ? `LOCATION:${esc(ev.place)}` : '', `DESCRIPTION:${esc(`N'oublie pas ton cadeau${ev.budget ? ` (budget ${ev.budget})` : ''}.`)}`,
    'BEGIN:VALARM', 'TRIGGER:-P3D', 'ACTION:DISPLAY', `DESCRIPTION:${esc(`${ev.title} dans 3 jours : as-tu ton cadeau ?`)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
}

function calendarButton(ev, id) {
  if (!ev.date) return null;
  return h('button', { type: 'button', class: 'btn', onclick: () => {
    download('noel-canadien.ics', ics(ev, id), 'text/calendar');
  } }, 'Ajouter à mon agenda (rappel 3 jours avant)');
}

function giftCard(to, w, onHide) {
  return h('div', { class: 'gift' },
    h('p', { class: 'label' }, 'Tu offres un cadeau à'),
    h('p', { class: 'name', tabindex: '-1' }, to),
    w ? [h('p', { class: 'label' }, 'Sa liste d’envies'), h('p', { class: 'wish' }, w)] : h('p', { class: 'muted' }, 'Pas de liste d’envies : à toi de mener l’enquête !'),
    h('p', { class: 'secret' }, `Chut… Joyeux Noël, les ${GROUP} !`),
    h('button', { type: 'button', class: 'btn small', onclick: onHide }, 'Masquer'));
}

// Paquet cadeau : le couvercle saute, puis le prénom apparaît.
function giftBox(to, w) {
  const out = h('div', { class: 'reveal', 'aria-live': 'polite' });
  const slow = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const present = h('button', { type: 'button', class: 'present', onclick: () => {
    present.classList.add('opening');
    setTimeout(() => {
      out.replaceChildren(giftCard(to, w, () => { present.classList.remove('opening'); out.replaceChildren(present); present.focus(); }));
      out.querySelector('.name').focus();
    }, slow ? 1100 : 0);
  } },
  h('span', { class: 'lid', 'aria-hidden': 'true' }),
  h('span', { class: 'box', 'aria-hidden': 'true' }),
  h('span', { class: 'present-label' }, 'Ouvre ton cadeau'));
  out.append(present);
  return h('section', { class: 'card', 'aria-label': 'Ton cadeau' }, out);
}

function videoBlock(v, who) {
  return h('section', { class: 'card video', 'aria-label': 'Ta vidéo' },
    v.embed ? h('div', { class: 'frame' }, h('iframe', {
      src: v.embed, title: `Vidéo pour ${who}`, allow: 'fullscreen; picture-in-picture; encrypted-media', allowfullscreen: true,
      loading: 'lazy', referrerpolicy: 'strict-origin-when-cross-origin', // YouTube exige l'origine ; le # ne part jamais
    })) : null,
    h('a', { class: 'btn', href: v.url, target: '_blank', rel: 'noopener noreferrer' }, v.embed ? 'Ouvrir la vidéo à part' : '▶ Regarder la vidéo'));
}

// Lien personnel du mode mail (#c=…), ou démo du mail d'essai (#demo).
async function giftView(raw, demo = false) {
  let d;
  if (demo) {
    d = { id: 'demo', n: 1, g: 'Rudolph', to: 'le Père Noël', w: 'Des carottes bien croquantes et une grasse matinée le 26.', vid: '', ev: { title: `Le Noël canadien des ${GROUP}`, budget: '20 €' } };
  } else {
    try { d = await unlockLink(raw); } catch {
      return home('Ce lien de cadeau est abîmé ou incomplet. Ouvre-le directement depuis ton mail.');
    }
  }
  const ev = cleanEv(d.ev), g = clean(d.g, 40), no = Number(d.n) || 1, v = videoInfo(d.vid);
  render(ev.title,
    demo ? status('Ceci est un essai avec un participant fictif. Le vrai mail mènera à ton propre tirage.', 'warn') : null,
    h('p', { class: 'lead' }, `Salut ${g} ! Le tirage${no > 1 ? ` n°${no}` : ''} est fait.`),
    v ? videoBlock(v, g) : null,
    giftBox(clean(d.to, 40), clean(d.w, 300)),
    eventInfo(ev),
    calendarButton(ev, clean(d.id, 20)));
}

function resultsView(raw) {
  const t = readPayload(raw);
  if (!t || typeof t.id !== 'string' || typeof t.e !== 'string' || !t.r || typeof t.r !== 'object') {
    return home('Ce lien de tirage est incomplet. Demande-le à nouveau à l’organisateur.');
  }
  const ev = cleanEv(t.ev), id = clean(t.id, 20), no = Number(t.n) || 1;
  const seenKey = `nc:seen:${id}`, seen = store.get(seenKey) || 0;
  if (no > seen) store.set(seenKey, no);
  const mine = myKeys(id).filter((k) => typeof t.r[k.name] === 'string');

  const reveal = (k) => {
    const out = h('div', { class: 'reveal', 'aria-live': 'polite' });
    const btn = h('button', { type: 'button', class: 'btn primary big', onclick: async () => {
      try {
        const res = await open(k.priv, t.e, t.r[k.name], info(id, no, k.name));
        out.replaceChildren(giftCard(clean(res.to, 40), clean(res.w, 300), () => { out.replaceChildren(btn); btn.focus(); }));
        out.querySelector('.name').focus();
      } catch {
        out.replaceChildren(status('Ta clé n’ouvre pas ce tirage. Tu t’es peut-être réinscrit·e après coup : préviens l’organisateur.', 'warn'));
      }
    } }, k.name === mine[0]?.name && mine.length === 1 ? 'Découvrir à qui j’offre' : `Voir à qui ${k.name} offre`);
    out.append(btn);
    return h('section', { class: 'card', 'aria-label': `Tirage de ${k.name}` }, mine.length > 1 ? h('h2', {}, k.name) : null, out);
  };

  render(ev.title,
    seen > no ? status(`Attention : ce tirage n°${no} a été remplacé par le tirage n°${seen}. Ouvre le lien le plus récent.`, 'warn') : null,
    h('p', { class: 'lead' }, mine.length === 1 ? `Bonjour ${mine[0].name} ! Le tirage n°${no} est fait.` : `Le tirage n°${no} est fait.`),
    mine.length ? mine.map(reveal) : h('section', { class: 'card' },
      h('h2', {}, 'Rien à découvrir sur cet appareil'),
      h('p', {}, 'Ce lien ne montre le résultat que sur le téléphone qui a servi à s’inscrire. Ouvre-le là-bas, ou ouvre d’abord ta clé de secours.'),
      h('p', { class: 'muted' }, 'Clé perdue ? Réinscris-toi avec le lien d’inscription, puis l’organisateur refait le tirage.')),
    eventInfo(ev),
    calendarButton(ev, id));
}

// ---------- Routage ----------
function route() {
  const hash = location.hash.slice(1);
  const eq = hash.indexOf('=');
  const [kind, raw] = eq > 0 ? [hash.slice(0, eq), hash.slice(eq + 1)] : [hash, ''];
  window.scrollTo(0, 0);
  ({ org: orgView, j: joinView, r: replyView, t: resultsView, k: restoreView, c: giftView, demo: () => giftView('', true) }[kind] ?? (() => home()))(raw);
}
document.querySelector('.brand span').textContent = `Les ${GROUP}`;
addEventListener('hashchange', route);
route();
