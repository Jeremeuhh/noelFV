// Page d'un participant pour un Noël : le calendrier de l'Avent (cases qui se débloquent en
// décembre, avec photos et vidéos) et son tirage, « À qui j'offre » (la personne à qui il offre son
// cadeau, ses envies, les détails). cadeau.html?e=<event_id>#tirage est le lien du mail du tirage :
// le tirage passe en tête de page, comme tant qu'il n'a pas été découvert.
// cadeau.html?e=<event_id>&case=<id> : lien du mail « Une nouvelle surprise t'attend », qui met
// cette case en avant.
import { boot, render } from '../lib/layout.js';
import { sb } from '../lib/supabase.js';
import { h, eventInfo, fmtDate, fmtMoney, revealed } from '../lib/dom.js';
import { message } from '../lib/errors.js';
import { mountBooster } from '../booster/booster.js';
import { mountCalendar } from '../advent/calendar.js';
import { scene } from '../decor/art.js';

const ctx = await boot({ auth: true });
const params = new URLSearchParams(location.search);
const wanted = params.get('e');
const { data: rows, error } = await sb.from('participants')
  .select('approved, events (id, title, budget, event_date, place, message, status, reveal_at)')
  .eq('user_id', ctx.user.id);
const mine = (rows ?? []).filter((r) => r.events);
const row = wanted ? mine.find((r) => r.events.id === wanted) : mine.length === 1 ? mine[0] : null;
const back = h('a', { class: 'btn', href: 'index.html' }, 'Retour à mes Noëls');

if (error) render('Ton Noël', h('p', { class: 'warn' }, message(error)), back);
else if (!row) render('Ton Noël', h('p', { class: 'lead' }, 'Ce Noël est introuvable, ou tu n’y participes pas.'), back);
else await show(row.events, row.approved);

async function show(ev, approved) {
  const title = h('p', { class: 'lead' }, ev.title);
  if (!approved) {
    return render('Ton Noël', title, scene('attente'), h('p', { class: 'card' }, 'Ton inscription attend la validation de l’organisateur.'), back);
  }
  const gift = await myDraw(ev);
  const calendar = h('div', { class: 'adv-mount' });
  const advent = h('section', { class: 'advent', 'aria-labelledby': 'advent-title' },
    h('h2', { id: 'advent-title' }, 'Calendrier de l’Avent'),
    h('p', { class: 'muted' }, 'Une case se débloque à chaque date : des vidéos et des photos à ouvrir, puis à garder.'),
    calendar);
  const first = gift.pending || location.hash === '#tirage';
  render(gift.pending ? 'Découvre à qui tu offres' : 'Ton Noël', title, first ? [gift.el, advent] : [advent, gift.el]);
  gift.mount?.();
  await mountCalendar(calendar, { eventId: ev.id, eventTitle: ev.title, focusItem: params.get('case') });
}

// Mon tirage : { el, pending (pas encore découvert : mis en tête), mount() (après insertion dans la page) }.
async function myDraw(ev) {
  const section = (...kids) => h('section', { class: 'big-gift', id: 'tirage', 'aria-labelledby': 'gift-title' },
    h('h2', { class: 'big-gift__title', id: 'gift-title' }, 'À qui j’offre'), ...kids);
  if (ev.status !== 'drawn') {
    return { el: section(h('div', { class: 'card' },
      h('p', {}, 'Le tirage n’est pas encore fait. Tu découvriras à qui tu offres un cadeau dès qu’il le sera.'),
      eventInfo(ev), h('a', { class: 'btn', href: 'profil.html' }, 'Noter mes envies'))) };
  }
  if (!revealed(ev)) {
    return { el: section(h('div', { class: 'card' },
      h('p', {}, `Le tirage est fait. Tu découvriras à qui tu offres ton cadeau le ${fmtDate(ev.reveal_at)}.`), eventInfo(ev))) };
  }
  const { data: mine, error: err } = await sb.rpc('my_assignment', { p_event_id: ev.id }).maybeSingle();
  if (err) return { el: section(h('p', { class: 'warn' }, message(err))) };
  if (!mine) {
    return { el: section(h('p', { class: 'card' }, 'Tu n’es pas encore dans le tirage : l’organisateur doit t’y ajouter. Reviens un peu plus tard.')) };
  }
  const stage = h('div', { class: 'stage' });
  const el = section(stage);
  if (!mine.opened_at) el.classList.add('big-gift--pending');
  return {
    el,
    pending: !mine.opened_at,
    mount: () => mountBooster(stage, {
      recipient: { name: mine.receiver_name, wishes: mine.receiver_wishes || undefined },
      event: {
        title: ev.title,
        date: ev.event_date || undefined,
        place: ev.place || undefined,
        budget: fmtMoney(ev.budget) || undefined,
        message: ev.message || undefined,
      },
      video: false, // les vidéos sont dans le calendrier de l'Avent
      alreadyOpened: !!mine.opened_at,
      onOpened: () => {
        el.classList.remove('big-gift--pending');
        sb.rpc('mark_opened', { p_event_id: ev.id }).then(({ error: e }) => e && console.warn('mark_opened', e.code));
      },
    }),
  };
}
