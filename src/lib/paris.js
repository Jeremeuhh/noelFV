// Heure de Paris, quel que soit le fuseau du navigateur : dates de déblocage du calendrier de l'Avent.
// L'organisateur saisit une date et une heure de Paris ; la base garde l'instant (timestamptz).

const TZ = 'Europe/Paris';
const numeric = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});
const fields = (t) => Object.fromEntries(numeric.formatToParts(new Date(t)).map((p) => [p.type, p.value]));

// Avance de Paris sur UTC (ms) à l'instant t : 1 h l'hiver, 2 h l'été.
function offset(t) {
  const p = fields(t);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(t / 1000) * 1000;
}

// « 2026-12-12 » et « 08:00 », heure de Paris -> « 2026-12-12T07:00:00.000Z ». null si la saisie est invalide.
// Heure qui n'existe pas (passage à l'heure d'été) : l'instant juste après le saut.
export function parisToIso(date, time = '00:00') {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? '');
  const h = /^(\d{2}):(\d{2})$/.exec(time ?? '');
  if (!d || !h || +h[1] > 23 || +h[2] > 59) return null;
  const wall = Date.UTC(+d[1], +d[2] - 1, +d[3], +h[1], +h[2]);
  if (new Date(wall).getUTCDate() !== +d[3]) return null; // 31 novembre, etc.
  let t = wall - offset(wall);
  t = wall - offset(t); // second passage : décalage pris au bon instant (jours de changement d'heure)
  return new Date(t).toISOString();
}

// Instant -> champs de formulaire en heure de Paris : { date: '2026-12-12', time: '08:00' }.
export function isoToParis(iso) {
  const p = fields(Date.parse(iso));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

const dayFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, day: 'numeric', month: 'short' });
const longFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });

// « 12 déc. » : l'étiquette d'une case.
export const dayLabel = (iso) => dayFmt.format(new Date(iso));

// « 8 h », « 8 h 30 » : l'heure de Paris, à la française.
export function hourLabel(iso) {
  const { time } = isoToParis(iso);
  const [hh, mm] = time.split(':');
  return `${+hh} h${mm === '00' ? '' : ` ${mm}`}`; // espaces insécables : « 8 h 30 » ne se coupe pas
}

// « samedi 12 décembre à 8 h » : pour les phrases complètes.
export const whenLabel = (iso) => `${longFmt.format(new Date(iso))} à ${hourLabel(iso)}`;
