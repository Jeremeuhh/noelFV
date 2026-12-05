// Illustrations de Noël originales (SVG), dessinées pour ce site : un sprite de <symbol> injecté
// une fois, puis des <use> partout. Que des attributs de présentation : la CSP (style-src 'self')
// refuse les attributs style="" dans du balisage injecté. Tout le décor est aria-hidden.

const SYMBOLS = `
<symbol id="nc-tree" viewBox="0 0 120 160">
  <rect x="53" y="132" width="14" height="22" rx="3" fill="#6b4226"/>
  <g stroke-linejoin="round" stroke-width="6">
    <path d="M12 138 60 66l48 72z" fill="#2c6a50" stroke="#2c6a50"/><path d="M12 138 60 66v72z" fill="#1f4d3a" stroke="#1f4d3a"/>
    <path d="M20 104 60 38l40 66z" fill="#2c6a50" stroke="#2c6a50"/><path d="M20 104 60 38v66z" fill="#1f4d3a" stroke="#1f4d3a"/>
    <path d="M30 72 60 18l30 54z" fill="#2c6a50" stroke="#2c6a50"/><path d="M30 72 60 18v54z" fill="#1f4d3a" stroke="#1f4d3a"/>
  </g>
  <path d="M24 128q36 16 74-8M34 94q26 14 54-6M42 62q18 10 38-4" fill="none" stroke="#e9c46a" stroke-width="2.5" stroke-linecap="round"/>
  <g fill="#c0392b"><circle cx="40" cy="116" r="5"/><circle cx="64" cy="100" r="4.5"/><circle cx="90" cy="134" r="4.5"/><circle cx="54" cy="52" r="3.5"/></g>
  <g fill="#fffdf8"><circle cx="76" cy="124" r="4.5"/><circle cx="72" cy="78" r="4"/><circle cx="26" cy="136" r="4"/></g>
  <g fill="#e9c46a"><circle cx="46" cy="84" r="4"/><circle cx="56" cy="134" r="4"/><circle cx="82" cy="102" r="3.5"/></g>
  <path d="M60 2l2.9 8 8.5.3-6.6 5.3 2.2 8.1-7-4.7-7 4.7 2.2-8.1-6.6-5.3 8.5-.3z" fill="#e9c46a" stroke="#c99a2e" stroke-width="1"/>
</symbol>
<symbol id="nc-gift" viewBox="0 0 64 64">
  <rect x="8" y="26" width="48" height="34" rx="3" fill="currentColor"/>
  <rect x="4" y="17" width="56" height="12" rx="3" fill="currentColor"/>
  <path d="M44 17h13a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-1v28a3 3 0 0 1-3 3h-9z" fill="#000" opacity=".13"/>
  <rect x="8" y="29" width="48" height="3" fill="#000" opacity=".15"/>
  <rect class="rb" x="28" y="17" width="8" height="43"/>
  <path class="rb" d="M32 18C27 5 13 5 16 14c2 5 9 5 16 4zm0 0c5-13 19-13 16-4-2 5-9 5-16 4z"/>
  <circle class="rb" cx="32" cy="18" r="4"/>
</symbol>
<symbol id="nc-santa" viewBox="0 0 120 150">
  <rect x="37" y="134" width="21" height="12" rx="5" fill="#1d2a24"/><rect x="62" y="134" width="21" height="12" rx="5" fill="#1d2a24"/>
  <path d="M35 88c-12 6-16 18-12 29l10-2c-2-8 0-15 7-19z" fill="#a3262a"/><circle cx="27" cy="119" r="7.5" fill="#1f4d3a"/>
  <path d="M85 88c11-5 17-16 14-30l-10 2c1 9-2 15-9 18z" fill="#a3262a"/><circle cx="94" cy="55" r="7.5" fill="#1f4d3a"/>
  <path d="M30 136c-4-34 6-58 30-60 24 2 34 26 30 60z" fill="#c0392b"/>
  <path d="M60 76c24 2 34 26 30 60H74c3-24-3-46-14-60z" fill="#a3262a"/>
  <rect x="55" y="84" width="10" height="48" fill="#fffdf8"/>
  <rect x="27" y="128" width="66" height="10" rx="5" fill="#fffdf8"/>
  <rect x="30" y="106" width="60" height="9" fill="#1d2a24"/><rect x="52" y="103.5" width="16" height="14" rx="2" fill="none" stroke="#e9c46a" stroke-width="3"/>
  <circle cx="60" cy="54" r="17" fill="#f2c9a5"/>
  <path d="M41 54c-2 22 8 34 19 34s21-12 19-34c-5 8-12 10-19 10s-14-2-19-10z" fill="#fffdf8"/>
  <path d="M60 63c-4-5-12-5-15 0 5 3 11 3 15 0zm0 0c4-5 12-5 15 0-5 3-11 3-15 0z" fill="#fffdf8" stroke="#e4dccd"/>
  <circle cx="60" cy="58" r="3.5" fill="#e8a07f"/>
  <circle cx="48" cy="57" r="3.5" fill="#e8a07f" opacity=".55"/><circle cx="72" cy="57" r="3.5" fill="#e8a07f" opacity=".55"/>
  <path d="M49 50q3-3 6 0m10 0q3-3 6 0" fill="none" stroke="#1d2a24" stroke-width="2" stroke-linecap="round"/>
  <path d="M42 42c0-18 12-28 28-28 12 0 20 8 24 20l-8 4c-3-6-7-9-12-9 4 4 6 9 6 13z" fill="#c0392b"/>
  <rect x="39" y="37" width="42" height="10" rx="5" fill="#fffdf8"/><circle cx="91" cy="38" r="6" fill="#fffdf8"/>
</symbol>
<symbol id="nc-reindeer" viewBox="0 0 120 110">
  <g fill="#6b4226"><rect x="80" y="68" width="7" height="34" rx="3"/><rect x="92" y="66" width="7" height="36" rx="3"/><rect x="44" y="68" width="7" height="34" rx="3"/><rect x="56" y="70" width="7" height="32" rx="3"/></g>
  <path d="M44 98h7v6h-7zm12 0h7v6h-7zm24 0h7v6h-7zm12 0h7v6h-7z" fill="#1d2a24"/>
  <ellipse cx="104" cy="54" rx="6" ry="4" fill="#fffdf8" transform="rotate(-30 104 54)"/>
  <ellipse cx="72" cy="62" rx="32" ry="17" fill="#8a5a3b"/><ellipse cx="70" cy="71" rx="22" ry="7" fill="#b78457"/>
  <path d="M40 62 31 34h15l10 26z" fill="#8a5a3b"/>
  <path d="M43 47l5 17-6 2-5-16z" fill="#a3262a"/><path d="M29 44l22-5 2 9-22 5z" fill="#c0392b"/><path d="M38 42l2 9m6-10 2 9" stroke="#e9c46a" stroke-width="2"/>
  <path d="M34 21 31 6m1 7-7-4m6-3 2-5m-2 5-5-2m14 15 4-15m-1 6 7-2m-6-4-1-5m1 5 5-3" fill="none" stroke="#d8b98a" stroke-width="3.2" stroke-linecap="round"/>
  <ellipse cx="44" cy="24" rx="7" ry="3.5" fill="#6b4226" transform="rotate(-25 44 24)"/>
  <ellipse cx="32" cy="30" rx="13" ry="10" fill="#8a5a3b"/><ellipse cx="21" cy="34" rx="8" ry="6" fill="#b78457"/>
  <circle cx="15" cy="33" r="3.5" fill="#1d2a24"/><circle cx="30" cy="27" r="2" fill="#1d2a24"/>
</symbol>
<symbol id="nc-sleigh" viewBox="0 0 104 72">
  <path d="M10 62h76q12 0 12-12M10 62q-8 0-7-7 1-5 7-4M28 62V52m42 10V52" fill="none" stroke="#c99a2e" stroke-width="4" stroke-linecap="round"/>
  <path d="M72 42c-7-10-3-25 10-27 11 2 15 17 9 27z" fill="#b78457"/><rect x="77" y="9" width="13" height="11" rx="2" fill="#1f4d3a"/><path d="M83.5 9v11" stroke="#e9c46a" stroke-width="2"/>
  <circle cx="52" cy="35" r="13" fill="#c0392b"/><circle cx="50" cy="19" r="8" fill="#f2c9a5"/>
  <path d="M42 20c0 10 4 15 8 15s8-5 8-15c-3 3-5 4-8 4s-5-1-8-4z" fill="#fffdf8"/>
  <path d="M42 16c0-9 6-13 12-13 5 0 8 3 10 8l-4 2c-1-2-3-3-5-3 2 2 3 4 3 6z" fill="#c0392b"/><rect x="41" y="13" width="18" height="5" rx="2.5" fill="#fffdf8"/><circle cx="63" cy="12" r="3" fill="#fffdf8"/>
  <path d="M14 54c-5-10-3-23 6-26l8 11h46l8-13c7 0 9 7 7 13l-6 15z" fill="#a3262a"/><path d="M19 45h64" stroke="#e9c46a" stroke-width="2.5"/>
</symbol>
<symbol id="nc-team" viewBox="0 0 300 80">
  <path d="M30 40q40 14 84 2 50 16 100 0" fill="none" stroke="#e9c46a" stroke-width="2"/>
  <use href="#nc-reindeer" x="0" y="2" width="76" height="70" transform="rotate(-8 38 37)"/>
  <use href="#nc-reindeer" x="88" y="6" width="76" height="70" transform="rotate(-5 126 41)"/>
  <use href="#nc-sleigh" x="190" y="4" width="108" height="75"/>
</symbol>
<symbol id="nc-cane" viewBox="0 0 34 84">
  <path d="M24 80V26a10 10 0 0 0-20 0" fill="none" stroke="#fffdf8" stroke-width="8" stroke-linecap="round"/>
  <path d="M24 80V26a10 10 0 0 0-20 0" fill="none" stroke="#c0392b" stroke-width="8" stroke-dasharray="6 7"/>
</symbol>
<symbol id="nc-holly" viewBox="0 0 72 52">
  <path d="M0 0q4-5 6-7 2 4 8 1 1 4 7-1 2 4 7 1 2 4 6 6-4 2-6 6-5-3-7 1-6-5-7-1-6-3-8 1-2-2-6-7z" transform="translate(34 30) rotate(196)" fill="#2c6a50"/>
  <path d="M0 0q4-5 6-7 2 4 8 1 1 4 7-1 2 4 7 1 2 4 6 6-4 2-6 6-5-3-7 1-6-5-7-1-6-3-8 1-2-2-6-7z" transform="translate(38 30) rotate(-16)" fill="#1f4d3a"/>
  <path d="M6 22 31 29m11 0 25-8" stroke="#163a2b" stroke-width="1.4" stroke-linecap="round"/>
  <g fill="#c0392b"><circle cx="31" cy="31" r="5"/><circle cx="41" cy="31" r="5"/><circle cx="36" cy="39" r="5"/></g>
  <g fill="#fffdf8" opacity=".7"><circle cx="29.5" cy="29.5" r="1.4"/><circle cx="39.5" cy="29.5" r="1.4"/><circle cx="34.5" cy="37.5" r="1.4"/></g>
</symbol>
<symbol id="nc-flake" viewBox="-12 -12 24 24">
  <g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">
    <path d="M0-10V10m-3-18.5 3 2.5 3-2.5m-6 17 3-2.5 3 2.5"/>
    <path d="M0-10V10m-3-18.5 3 2.5 3-2.5m-6 17 3-2.5 3 2.5" transform="rotate(60)"/>
    <path d="M0-10V10m-3-18.5 3 2.5 3-2.5m-6 17 3-2.5 3 2.5" transform="rotate(120)"/>
  </g>
</symbol>
<symbol id="nc-bauble" viewBox="0 0 40 48">
  <rect x="15" y="3" width="10" height="8" rx="2" fill="#c99a2e"/>
  <circle cx="20" cy="28" r="18" fill="currentColor"/>
  <path d="M3 25q8.5 6 17 0t17 0" fill="none" stroke="#e9c46a" stroke-width="2.5"/>
  <path d="M5 33q7.5 5 15 0t15 0" fill="none" stroke="#e9c46a" stroke-width="1.5" stroke-dasharray="1 4" stroke-linecap="round"/>
  <ellipse cx="12" cy="20" rx="3.5" ry="6" fill="#fff" opacity=".35" transform="rotate(35 12 20)"/>
</symbol>
<symbol id="nc-hat" viewBox="0 0 80 64">
  <path d="M10 48C12 24 28 8 50 10c12 1 20 10 22 22-6-6-12-8-18-6 4 6 6 14 6 22z" fill="#c0392b"/>
  <path d="M50 10c12 1 20 10 22 22-6-6-12-8-18-6-1-6-2-11-4-16z" fill="#a3262a"/>
  <rect x="4" y="44" width="62" height="14" rx="7" fill="#fffdf8"/><circle cx="72" cy="33" r="7" fill="#fffdf8"/>
  <path d="M10 51h50" stroke="#e4dccd" stroke-width="2" stroke-dasharray="2 5" stroke-linecap="round"/>
</symbol>`;

// Une illustration du sprite : <svg class="..."><use href="#nc-x"/></svg>.
export const art = (id, cls = '') =>
  `<svg class="art ${cls}" aria-hidden="true" focusable="false"><use href="#nc-${id}"/></svg>`;

function fromHtml(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export function injectSprite() {
  if (document.getElementById('nc-sprite')) return;
  document.body.prepend(fromHtml(`<svg id="nc-sprite" class="sprite" aria-hidden="true" focusable="false"><defs>${SYMBOLS}</defs></svg>`));
}

// Scènes illustrées (décor riche) : un sol enneigé et des éléments placés en CSS (decor.css).
const SCENES = {
  accueil: [
    art('tree', 's-tree'), art('santa', 's-santa'),
    art('gift', 's-gift g-red'), art('gift', 's-gift2 g-green'), art('gift', 's-gift3 g-gold'),
    art('cane', 's-cane'),
    art('gift', 'float f1 g-green'), art('bauble', 'float f2 b-red'), art('flake', 'float f4 flake'),
  ],
  inscription: [
    art('reindeer', 's-deer'), art('tree', 's-tree s-tree--small'),
    art('gift', 's-gift g-green'), art('gift', 's-gift2 g-red'),
    art('hat', 'float f1'), art('bauble', 'float f2 b-gold'), art('flake', 'float f4 flake'),
  ],
  attente: [
    art('sleigh', 's-sleigh'), art('reindeer', 's-deer s-deer--front'), art('tree', 's-tree s-tree--small'),
    art('gift', 's-gift g-gold'), art('cane', 's-cane'),
    art('gift', 'float f1 g-red'), art('bauble', 'float f2 b-green'), art('flake', 'float f4 flake'),
  ],
};

export function scene(kind) {
  return fromHtml(`<div class="scene scene--${kind}" aria-hidden="true">
    <svg class="scene__snow" viewBox="0 0 400 40" preserveAspectRatio="none" focusable="false"><path d="M0 40q14-16 50-20 40-10 90-4t130-2q100-4 130 26z" fill="#fffdf8"/><path d="M0 40q14-16 50-20 40-10 90-4t130-2q100-4 130 26" fill="none" stroke="#e4dccd" stroke-width="2"/></svg>
    ${SCENES[kind].join('')}</div>`);
}

// Petite illustration d'état vide, à côté du texte qui explique quoi faire.
const EMPTY = {
  personne: [art('hat', 'e-hat'), art('gift', 'e-gift g-green')],
  noel: [art('tree', 'e-tree'), art('gift', 'e-gift g-red')],
};
export const emptyArt = (kind) => fromHtml(`<div class="empty-art empty-art--${kind}" aria-hidden="true">${EMPTY[kind].join('')}</div>`);

// Même illustration, en élément (pour les pages construites avec h()).
export const artEl = (id, cls = '') => fromHtml(art(id, cls));
