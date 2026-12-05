// Paquets-cadeaux illustrés, réutilisables (ex. grille d'un calendrier de l'Avent).
//
//   import { GIFT_VARIANTS, giftSvg, giftFor } from '../decor/gifts.js';
//   el.innerHTML = giftSvg('ecossais', { size: 96 });          // décoratif : aria-hidden
//   el.innerHTML = giftSvg(giftFor(day), { label: 'Paquet du 5 décembre' }); // role="img"
//
// giftSvg(variant, opts) -> string : un <svg> autonome, viewBox 0 0 100 100, paquet posé en bas
// (ombre comprise), donc tous les paquets s'alignent dans une grille.
//   opts.size      taille en px (largeur = hauteur), 96 par défaut ; null : pas de width/height
//   opts.label     texte alternatif ; sans lui, le SVG est aria-hidden (décor)
//   opts.className classes ajoutées au <svg>
// Variante inconnue : 'classique'. Chaque appel a ses propres id de motifs (plusieurs paquets
// identiques peuvent cohabiter). Aucun attribut style="" : compatible avec la CSP du site.
// giftFor(n) -> variante stable pour un entier (jour, rang) : n % GIFT_VARIANTS.length.

const C = { red: '#c0392b', red2: '#a3262a', green: '#2c6a50', green2: '#1f4d3a', gold: '#e9c46a', gold2: '#c99a2e', cream: '#fffdf8', line: '#e4dccd', kraft: '#c99c6b', kraft2: '#b0844f', brown: '#6b4226' };

const shadow = (rx = 36) => `<ellipse cx="50" cy="95" rx="${rx}" ry="4" fill="#000" opacity=".12"/>`;
const shade = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#000" opacity=".12"/>`;

// Nœud à deux boucles et deux pans, centré en (x, y).
const bow = (x, y, color, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})" fill="${color}">
  <path d="M0 0C-8-18-28-18-23-5c3 7 14 7 23 5zm0 0C8-18 28-18 23-5-3 7-14 7-23 5z"/>
  <path d="M-3 3l-8 14 5-1 2 5 5-16zm6 0 8 14-5-1-2 5-5-16z"/>
  <circle r="5"/><path d="M-12-6q6-6 10-3m14 3q-6-6-10-3" fill="none" stroke="#000" stroke-opacity=".15" stroke-width="1.5"/></g>`;

// Boîte à couvercle : corps, couvercle, ombre sous le couvercle, côté droit plus sombre.
const box = (x, y, w, h, lid, paper) => `
  <rect x="${x}" y="${y + lid - 2}" width="${w}" height="${h - lid + 2}" rx="3" fill="${paper}"/>
  ${shade(x + w * 0.72, y + lid - 2, w * 0.28, h - lid + 2)}
  <rect x="${x - 4}" y="${y}" width="${w + 8}" height="${lid}" rx="3" fill="${paper}"/>
  ${shade(x + w * 0.72 + 2, y, w * 0.28 + 2, lid)}
  <rect x="${x}" y="${y + lid}" width="${w}" height="3" fill="#000" opacity=".16"/>`;

const VARIANTS = {
  // Rouge à petits pois dorés, ruban doré en croix.
  classique: (u) => `<defs><pattern id="${u}" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="5" cy="5" r="1.3" fill="${C.gold}" opacity=".55"/></pattern></defs>
    ${shadow()}${box(16, 32, 68, 62, 15, C.red)}<rect x="12" y="32" width="76" height="62" fill="url(#${u})"/>
    <rect x="45" y="32" width="10" height="62" fill="${C.gold}"/><rect x="16" y="64" width="68" height="9" fill="${C.gold}"/>${bow(50, 32, C.gold)}`,

  // Haute boîte verte à rayures crème en biais, ruban rouge.
  rayures: (u) => `<defs><pattern id="${u}" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(40)"><rect width="4" height="10" fill="${C.cream}" opacity=".85"/></pattern></defs>
    ${shadow(28)}${box(26, 24, 48, 70, 13, C.green)}<rect x="22" y="24" width="56" height="70" fill="url(#${u})"/>
    <rect x="45" y="24" width="10" height="70" fill="${C.red}"/>${bow(50, 24, C.red, 0.9)}`,

  // Boîte plate crème semée d'étoiles dorées, ruban vert.
  etoiles: (u) => `<defs><pattern id="${u}" width="16" height="14" patternUnits="userSpaceOnUse"><path d="M8 2l1.5 3.6 3.9.3-3 2.5.9 3.8L8 10.2l-3.3 2 .9-3.8-3-2.5 3.9-.3z" fill="${C.gold2}" opacity=".8"/></pattern></defs>
    ${shadow(42)}${box(10, 52, 80, 42, 12, C.cream)}<rect x="6" y="52" width="88" height="42" fill="url(#${u})"/>
    <rect x="6" y="52" width="88" height="12" rx="3" fill="none" stroke="${C.line}"/><rect x="10" y="64" width="80" height="30" rx="3" fill="none" stroke="${C.line}"/>
    <rect x="45" y="52" width="10" height="42" fill="${C.green}"/><rect x="10" y="72" width="80" height="8" fill="${C.green}"/>${bow(50, 52, C.green, 0.8)}`,

  // Boîte à chapeau ronde, rouge à pois crème, ruban vert.
  pois: (u) => `<defs><pattern id="${u}" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="2.2" fill="${C.cream}"/><circle cx="9" cy="9" r="2.2" fill="${C.cream}"/></pattern></defs>
    ${shadow(34)}<path d="M18 44v40a32 9 0 0 0 64 0V44z" fill="${C.red}"/><path d="M18 44v40a32 9 0 0 0 64 0V44z" fill="url(#${u})"/>
    <path d="M62 44v48a32 9 0 0 0 20-8V44z" fill="#000" opacity=".12"/>
    <path d="M15 36v10a35 10 0 0 0 70 0V36z" fill="${C.red2}"/><ellipse cx="50" cy="36" rx="35" ry="10" fill="${C.red}"/>
    <path d="M45 46v47h10V46zm-2-20h14v20H43z" fill="${C.green}"/>${bow(50, 32, C.green, 0.85)}`,

  // Écossais rouge et vert (chemise de bûcheron), ruban crème.
  ecossais: (u) => `<defs><pattern id="${u}" width="18" height="18" patternUnits="userSpaceOnUse"><rect width="18" height="18" fill="${C.red2}"/><rect width="18" height="7" fill="${C.green2}" opacity=".6"/><rect width="7" height="18" fill="${C.green2}" opacity=".6"/><path d="M12 0v18M0 12h18" stroke="${C.gold}" stroke-width="1" opacity=".7"/></pattern></defs>
    ${shadow()}${box(16, 32, 68, 62, 15, `url(#${u})`)}
    <rect x="45" y="32" width="10" height="62" fill="${C.cream}"/><rect x="16" y="62" width="68" height="9" fill="${C.cream}"/>${bow(50, 32, C.cream)}`,

  // Papier kraft, ficelle, étiquette et brin de sapin.
  kraft: () => `${shadow(34)}${box(18, 34, 64, 60, 12, C.kraft)}
    <path d="M47 34v60m6-60v60M18 63h64m-64 5h64" stroke="${C.brown}" stroke-width="1.6"/>
    <path d="M53 66l14 8" stroke="${C.brown}" stroke-width="1.2"/><g transform="rotate(18 72 80)"><path d="M64 74h18v12H64l-5-6z" fill="${C.cream}"/><circle cx="63" cy="80" r="1.6" fill="${C.kraft2}"/></g>
    <g fill="${C.green}"><path d="M50 34l-16-8 4 5-6 1 8 3-3 4z"/><path d="M50 34l16-9-4 6 6 1-8 3 3 4z" fill="${C.green2}"/></g>
    <g fill="${C.red}"><circle cx="47" cy="31" r="3.5"/><circle cx="54" cy="31" r="3.5"/><circle cx="50.5" cy="26" r="3.5"/></g>`,

  // Papillote : cylindre à rayures rouges, extrémités dorées froncées.
  papillote: (u) => `<defs><pattern id="${u}" width="12" height="10" patternUnits="userSpaceOnUse"><rect width="12" height="10" fill="${C.cream}"/><rect width="6" height="10" fill="${C.red}"/></pattern></defs>
    ${shadow(40)}<path d="M28 60 8 46l5 18-5 18 20-14zm44 0 20-14-5 18 5 18-20-14z" fill="${C.gold}"/>
    <path d="M13 64h10m54 0h10" stroke="${C.gold2}" stroke-width="2"/>
    <rect x="26" y="46" width="48" height="36" rx="10" fill="url(#${u})"/><rect x="26" y="68" width="48" height="14" rx="7" fill="#000" opacity=".1"/>
    <rect x="22" y="52" width="7" height="24" rx="3" fill="${C.gold2}"/><rect x="71" y="52" width="7" height="24" rx="3" fill="${C.gold2}"/>`,

  // Vert sapin sous la neige : flocons blancs, ruban rouge décentré.
  flocons: (u) => `<defs><pattern id="${u}" width="20" height="20" patternUnits="userSpaceOnUse"><g transform="translate(10 10)" stroke="${C.cream}" stroke-width="1.2" stroke-linecap="round" opacity=".75"><path d="M0-5V5M-4.3-2.5 4.3 2.5M-4.3 2.5 4.3-2.5"/></g><circle cx="1" cy="2" r="1" fill="${C.cream}" opacity=".6"/></pattern></defs>
    ${shadow(32)}${box(20, 28, 60, 66, 14, C.green2)}<rect x="16" y="28" width="68" height="66" fill="url(#${u})"/>
    <rect x="58" y="28" width="9" height="66" fill="${C.red}"/><rect x="20" y="60" width="60" height="9" fill="${C.red}"/>${bow(62, 28, C.red, 0.85)}`,
};

export const GIFT_VARIANTS = Object.freeze(Object.keys(VARIANTS));
export const giftFor = (n) => GIFT_VARIANTS[((Math.trunc(n) % GIFT_VARIANTS.length) + GIFT_VARIANTS.length) % GIFT_VARIANTS.length];

let seq = 0;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function giftSvg(variant, { size = 96, label = '', className = '' } = {}) {
  const draw = VARIANTS[variant] ?? VARIANTS.classique;
  const dims = size == null ? '' : ` width="${Number(size)}" height="${Number(size)}"`;
  const a11y = label ? ` role="img" aria-label="${esc(label)}"` : ' aria-hidden="true"';
  const cls = ['gift', `gift--${VARIANTS[variant] ? variant : 'classique'}`, className].filter(Boolean).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"${dims} class="${esc(cls)}"${a11y} focusable="false">${draw(`ncg${++seq}`)}</svg>`;
}
