// Images des mails (public/email/) rendues depuis les illustrations SVG du site : Chromium headless,
// densité 2 (PNG @2x), puis réduction de palette par Pillow si Python est là (sinon PNG brut).
//   node scripts/mail-images.mjs
// Gmail n'affiche pas le SVG : les mails n'utilisent que ces PNG, servis en absolu par GitHub Pages.
import { readFileSync, writeFileSync, copyFileSync, statSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { basename } from 'node:path';
import { chromium } from '@playwright/test';
import { giftSvg } from '../src/decor/gifts.js';

const OUT = new URL('../public/email/', import.meta.url);
mkdirSync(OUT, { recursive: true });

// Le sprite du site (src/decor/art.js) : mêmes dessins que sur les pages.
const SYMBOLS = readFileSync(new URL('../src/decor/art.js', import.meta.url), 'utf8').match(/const SYMBOLS = `([\s\S]*?)`;/)[1];
const use = (id, x, y, w, h, extra = '') => `<use href="#nc-${id}" x="${x}" y="${y}" width="${w}" height="${h}" ${extra}/>`;

// Hasard reproductible : les étoiles restent à la même place d'un rendu à l'autre.
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function header() {
  const W = 600, H = 150;
  const stars = Array.from({ length: 46 }, () => {
    const x = (rnd() * W).toFixed(1), y = (8 + rnd() * 92).toFixed(1);
    return `<circle cx="${x}" cy="${y}" r="${(0.5 + rnd() * 0.8).toFixed(2)}" opacity="${(0.4 + rnd() * 0.5).toFixed(2)}"/>`;
  }).join('');
  const sparkle = (x, y, s) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0-6l1.4 4.6L6 0 1.4 1.4 0 6-1.4 1.4-6 0l4.6-1.4z"/>`;
  // Guirlande : un fil en festons, une ampoule au creux de chaque feston, avec son halo.
  const SW = 50, colors = ['#ff6f61', '#ffd66b', '#86dcaa', '#fff1c9'];
  let wire = '', bulbs = '';
  for (let i = 0, x = -10; x < W; i++, x += SW) {
    wire += `<path d="M${x} 2q${SW / 2} 20 ${SW} 0" fill="none" stroke="#0b2118" stroke-width="1.6"/>`;
    const bx = x + SW / 2, c = colors[i % 4];
    bulbs += `<circle cx="${bx}" cy="20" r="11" fill="url(#halo${i % 4})"/>
      <rect x="${bx - 2.5}" y="10" width="5" height="4" rx="1" fill="#c99a2e"/>
      <path d="M${bx} 13c3.6 0 4.6 3.4 4.6 6.2 0 3-2 5.6-4.6 5.6s-4.6-2.6-4.6-5.6c0-2.8 1-6.2 4.6-6.2z" fill="${c}"/>`;
  }
  const halos = colors.map((c, i) => `<radialGradient id="halo${i}"><stop offset="0" stop-color="${c}" stop-opacity=".55"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>${halos}
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#143528"/><stop offset=".25" stop-color="#143528"/><stop offset="1" stop-color="#1f4d3a"/></linearGradient>
    <radialGradient id="moonglow"><stop offset=".35" stop-color="#f6e3a6" stop-opacity=".35"/><stop offset="1" stop-color="#f6e3a6" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/>
  <g fill="#f6e3a6">${stars}${sparkle(84, 64, 0.9)}${sparkle(548, 40, 0.7)}${sparkle(300, 30, 0.6)}</g>
  <circle cx="452" cy="60" r="58" fill="url(#moonglow)"/>
  <circle cx="452" cy="60" r="27" fill="#f6e3a6"/>
  <circle cx="444" cy="54" r="5" fill="#e9c46a" opacity=".45"/><circle cx="461" cy="70" r="3.5" fill="#e9c46a" opacity=".4"/>
  <path d="M398 78q60 4 118-22 30-12 70-14" fill="none" stroke="#e9c46a" stroke-width="1.6" stroke-dasharray="1 6" stroke-linecap="round" opacity=".7"/>
  <g transform="rotate(7 300 70)">${use('team', 180, 30, 230, 61)}</g>
  <path d="M0 150V120q60-18 130-8 70 12 140-4 80-14 170 0 90 14 160 2v40z" fill="#173f2f"/>
  ${use('tree', 92, 92, 20, 27)}${use('tree', 108, 98, 15, 20)}${use('tree', 498, 92, 22, 29)}${use('tree', 520, 100, 14, 19)}
  <path d="M0 150v-18q90-20 190-6t200 0q110-16 210 4v20z" fill="#fffdf8"/>
  <path d="M0 132q90-20 190-6t200 0q110-16 210 4" fill="none" stroke="#e4dccd" stroke-width="1.5"/>
  ${wire}${bulbs}
</svg>`;
}

// Vignettes posées sur le papier de la carte : fond transparent (lisibles aussi en mode sombre).
const spot = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const ground = (cx, cy, rx) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="5" fill="#000" opacity=".1"/>`;
const gift = (variant, x, y, size) => giftSvg(variant, { size }).replace('<svg ', `<svg x="${x}" y="${y}" `);

const IMAGES = {
  // Confirmation : le Père Noël accueille, un paquet à ses pieds.
  'spot-pere-noel': spot(170, 140, `${ground(80, 134, 60)}${use('santa', 22, 0, 108, 135)}${gift('ecossais', 104, 82, 58)}`),
  // Mot de passe : le renne, prêt à repartir.
  'spot-renne': spot(170, 140, `${ground(88, 133, 62)}${use('reindeer', 22, 6, 142, 130)}`),
  // C'est tiré : une pile de paquets.
  'spot-paquets': spot(230, 120, `${gift('pois', 12, 32, 88)}${gift('classique', 74, 6, 112)}${gift('rayures', 150, 44, 74)}`),
  // Calendrier de l'Avent : un brin de houx posé sur la case.
  houx: spot(72, 52, use('holly', 0, 0, 72, 52)),
  // Pied de carte : la bande tricotée du site (motif de 56 px ramené à 24 px).
  tricot: `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="24"><rect width="600" height="24" fill="url(#t)"/><defs><pattern id="t" width="24" height="24" patternUnits="userSpaceOnUse"><image href="data:image/svg+xml,${encodeURIComponent(knitTile())}" width="24" height="24"/></pattern></defs></svg>`,
  bandeau: header(),
};

function knitTile() {
  // Copie du motif de .foot::before (src/style.css).
  return `<svg xmlns='http://www.w3.org/2000/svg' width='56' height='56'><defs><pattern id='k' width='8' height='8' patternUnits='userSpaceOnUse'><path d='M.6.6 4 7.4 7.4.6' fill='none' stroke='#000' stroke-opacity='.2' stroke-width='1.2' stroke-linejoin='round'/></pattern></defs><rect width='56' height='56' fill='#a3262a'/><path d='M0 0h56v8H0zm0 48h56v8H0z' fill='#1f4d3a'/><path d='M0 8h8v8H0zm16 0h8v8h-8zm16 0h8v8h-8zm16 0h8v8h-8zM8 40h8v8H8zm16 0h8v8h-8zm16 0h8v8h-8zM24 16h8v8h-8zm-8 8h8v8h-8zm16 0h8v8h-8zm-8 8h8v8h-8z' fill='#fffdf8'/><path d='M24 24h8v8h-8z' fill='#e9c46a'/><rect width='56' height='56' fill='url(#k)'/></svg>`;
}

const OPAQUE = new Set(['bandeau', 'tricot']);
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ deviceScaleFactor: 2 });
for (const [name, svg] of Object.entries(IMAGES)) {
  await page.setContent(`<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block}</style>
    <svg width="0" height="0" style="position:absolute"><defs>${SYMBOLS}</defs></svg>${svg.replace('<svg ', '<svg id="art" ')}`);
  await page.locator('#art').screenshot({ path: fileURLToPath(new URL(`${name}.png`, OUT)), omitBackground: !OPAQUE.has(name) });
}
await browser.close();

// Palette réduite (256 couleurs, alpha conservé) : même rendu à l'œil, poids divisé par 3 ou 4.
const files = Object.keys(IMAGES).map((n) => fileURLToPath(new URL(`${n}.png`, OUT)));
const py = spawnSync('python', ['-c', `
import sys
from PIL import Image
for f in sys.argv[1:]:
    im = Image.open(f).convert('RGBA')
    a = im.getchannel('A').point(lambda v: 0 if v < 8 else v)  # presque transparent : transparent
    im = Image.composite(im, Image.new('RGBA', im.size, (0, 0, 0, 0)), a.point(lambda v: 255 if v else 0))
    im.putalpha(a)
    q = im.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
    if q.palette.mode == 'RGBA':  # l'octree arrondit le vide à alpha 1 : on le remet à 0
        pal = bytearray(q.getpalette('RGBA'))
        for i in range(3, len(pal), 4):
            if pal[i] < 8: pal[i] = 0
        q.putpalette(bytes(pal), 'RGBA')
    q.save(f, optimize=True)
`, ...files], { stdio: 'inherit' });
if (py.status !== 0) console.warn('Pillow indisponible : PNG laissés en couleurs pleines.');

// La police des titres, pour les clients qui chargent les polices web (Apple Mail, iOS).
copyFileSync(new URL('../src/fonts/berkshire-swash-latin.woff2', import.meta.url), new URL('berkshire-swash.woff2', OUT));
copyFileSync(new URL('../src/fonts/OFL-BerkshireSwash.txt', import.meta.url), new URL('OFL-BerkshireSwash.txt', OUT));

let total = 0;
for (const f of files) { const s = statSync(f).size; total += s; console.log(`${basename(f).padEnd(22)} ${(s / 1024).toFixed(1)} Ko`); }
console.log(`Images : ${(total / 1024).toFixed(1)} Ko au total`);
