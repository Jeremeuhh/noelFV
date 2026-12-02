// Mise en forme des détails de l'événement, en français.

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/**
 * "2026-12-24T19:00:00" -> "Jeudi 24 décembre 2026 à 19 h".
 * Une date seule ("2026-12-01") est lue en heure locale, sans l'heure : "Mardi 1er décembre 2026".
 * Une valeur illisible est rendue telle quelle.
 */
export function formatEventDate(iso) {
  if (!iso) return '';
  const raw = String(iso).trim();
  const only = DATE_ONLY.exec(raw);
  const d = only ? new Date(+only[1], +only[2] - 1, +only[3]) : new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;

  const p = Object.fromEntries(DAY.formatToParts(d).map(({ type, value }) => [type, value]));
  let text = `${p.weekday} ${d.getDate() === 1 ? '1er' : p.day} ${p.month} ${p.year}`;
  if (!only && /T\d{2}:\d{2}/.test(raw)) {
    const min = d.getMinutes();
    text += ` à ${d.getHours()} h${min ? ` ${String(min).padStart(2, '0')}` : ''}`;
  }
  return text.charAt(0).toUpperCase() + text.slice(1);
}
