// Page cadeau d'un participant : attente du tirage, puis ouverture (destinataire, envies, détails
// de l'événement) et sa vidéo, lue et téléchargée par URL signée.
import { boot, render } from '../lib/layout.js';
import { sb } from '../lib/supabase.js';
import { h, eventInfo, fmtDate, fmtMoney, revealed } from '../lib/dom.js';
import { message } from '../lib/errors.js';
import { videoFilename } from '../lib/video.js';
import { mountBooster } from '../booster/booster.js';
import { scene } from '../decor/art.js';
import poster from '../../assets/video.jpg';

const SIGNED_FOR = 6 * 3600; // secondes : de quoi regarder la vidéo plusieurs fois sans recharger

const ctx = await boot({ auth: true });
const wanted = new URLSearchParams(location.search).get('e');
const { data: rows, error } = await sb.from('participants')
  .select('approved, events (id, title, budget, event_date, place, message, status, reveal_at)')
  .eq('user_id', ctx.user.id);
const mine = (rows ?? []).filter((r) => r.events);
const row = wanted ? mine.find((r) => r.events.id === wanted) : mine.length === 1 ? mine[0] : null;
const back = h('a', { class: 'btn', href: 'index.html' }, 'Retour à mes Noëls');

if (error) render('Ton cadeau', h('p', { class: 'warn' }, message(error)), back);
else if (!row) render('Ton cadeau', h('p', { class: 'lead' }, 'Ce Noël est introuvable, ou tu n’y participes pas.'), back);
else await show(row.events, row.approved);

async function show(ev, approved) {
  const title = h('p', { class: 'lead' }, ev.title);
  if (!approved) {
    return render('Ton cadeau', title, scene('attente'), h('p', { class: 'card' }, 'Ton inscription attend la validation de l’organisateur.'), back);
  }
  if (ev.status !== 'drawn') {
    return render('Patience…', title, scene('attente'), h('section', { class: 'card' },
      h('p', {}, 'Le tirage n’est pas encore fait. Tu pourras ouvrir ton cadeau dès qu’il le sera.'),
      eventInfo(ev), h('a', { class: 'btn', href: 'profil.html' }, 'Noter mes envies')));
  }
  if (!revealed(ev)) {
    return render('Patience…', title, scene('attente'), h('section', { class: 'card' },
      h('p', {}, `Le tirage est fait. Ton cadeau s’ouvrira le ${fmtDate(ev.reveal_at)}.`), eventInfo(ev)));
  }

  const { data: gift, error: err } = await sb.rpc('my_assignment', { p_event_id: ev.id }).maybeSingle();
  if (err) return render('Ton cadeau', title, h('p', { class: 'warn' }, message(err)), back);
  if (!gift) {
    return render('Presque…', title, h('p', { class: 'card' }, 'Tu n’es pas encore dans le tirage : l’organisateur doit t’y ajouter. Reviens un peu plus tard.'), back);
  }

  const stage = h('div', { class: 'stage' });
  render('Ton cadeau', title, stage);
  mountBooster(stage, {
    recipient: { name: gift.receiver_name, wishes: gift.receiver_wishes || undefined },
    event: {
      title: ev.title,
      date: ev.event_date || undefined,
      place: ev.place || undefined,
      budget: fmtMoney(ev.budget) || undefined,
      message: ev.message || undefined,
    },
    video: await myVideo(ev),
    alreadyOpened: !!gift.opened_at,
    onOpened: () => { sb.rpc('mark_opened', { p_event_id: ev.id }).then(({ error: e }) => e && console.warn('mark_opened', e.code)); },
  });
}

// Vidéo du participant (la RLS ne la montre qu'à lui, une fois le cadeau visible) ; null sinon.
async function myVideo(ev) {
  const { data: v } = await sb.from('videos').select('path').eq('event_id', ev.id).eq('user_id', ctx.user.id).maybeSingle();
  if (!v) return null;
  const filename = videoFilename(ev.title);
  const bucket = sb.storage.from('videos');
  const [play, save] = await Promise.all([
    bucket.createSignedUrl(v.path, SIGNED_FOR),
    bucket.createSignedUrl(v.path, SIGNED_FOR, { download: filename }),
  ]);
  if (play.error) return null;
  return { url: play.data.signedUrl, posterUrl: poster, downloadUrl: save.data?.signedUrl, filename };
}
