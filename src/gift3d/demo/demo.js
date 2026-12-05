// Démo de l'ouverture 3D (src/gift3d) : les 8 papiers, une surimpression plein écran comme celle
// du calendrier, et un faux contenu révélé à la fin (ou par le repli 2D si la 3D est refusée).
//
// ?variant=ecossais ouvre directement cette case ; ?software accepte un WebGL émulé (tests
// headless) ; ?slow=10 joue l'ouverture dix fois plus lentement (captures).
// window.__gift3dDemo.runs garde une trace de chaque ouverture pour les tests.
import { GIFT_VARIANTS, giftSvg } from '../../decor/gifts.js';
import { art, injectSprite } from '../../decor/art.js';

const params = new URLSearchParams(location.search);
const slow = Number(params.get('slow')) || 1;
const demo = (window.__gift3dDemo = { runs: [] });
const $ = (sel) => document.querySelector(sel);
const stage = $('.g3d-demo__stage');
const layer = $('.g3d-demo__layer');
const reveal = $('.g3d-demo__reveal');
let current = null;
let opener = null;

injectSprite();
$('.g3d-demo__photos').innerHTML = [['tree', 'Le sapin'], ['sleigh', 'Le traîneau'], ['reindeer', 'Le renne']]
  .map(([id, caption]) => `<figure class="g3d-demo__photo">${art(id)}<figcaption>${caption}</figcaption></figure>`)
  .join('');

const grid = $('.g3d-demo__grid');
GIFT_VARIANTS.forEach((variant, i) => {
  const li = document.createElement('li');
  li.innerHTML = `<button type="button" class="g3d-demo__cell" data-variant="${variant}">${giftSvg(variant, { size: 88 })}<span class="g3d-demo__num">${i + 1}</span><span>${variant}</span></button>`;
  li.firstElementChild.addEventListener('click', (e) => open(variant, `${i + 1} déc.`, e.currentTarget));
  grid.append(li);
});

function close() {
  current?.abort();
  current = null;
  stage.hidden = true;
  reveal.hidden = true;
  document.body.classList.remove('g3d-demo--open');
  opener?.focus();
}

async function open(variant, label, from) {
  if (current) return;
  opener = from;
  const ctrl = (current = new AbortController());
  const run = { variant, label, started: performance.now() };
  demo.runs.push(run);
  stage.hidden = false;
  reveal.hidden = true;
  document.body.classList.add('g3d-demo--open');
  $('.g3d-demo__day').textContent = label;
  // Dernier geste (relâché ou touche) : mesure la durée entre le geste et la fin.
  const mark = () => (run.gesture = performance.now());
  stage.addEventListener('pointerup', mark, { capture: true, signal: ctrl.signal });
  stage.addEventListener('keydown', mark, { capture: true, signal: ctrl.signal });
  let mode = '3D';
  try {
    const { playGift3D } = await import('../gift3d.js');
    await playGift3D(layer, {
      variant,
      label,
      signal: ctrl.signal,
      allowSoftware: params.has('software'),
      timeScale: 1 / slow,
      onOpened: () => (run.opened = performance.now()),
    });
    run.result = 'resolved';
  } catch (err) {
    run.result = 'rejected';
    run.reason = err.reason ?? err.name;
    if (err.name === 'AbortError') return;
    mode = '2D';
  }
  run.ended = performance.now();
  run.layers = layer.childElementCount; // 0 : la couche 3D s'est bien retirée
  $('.g3d-demo__note').textContent = mode === '3D' ? 'Ouverture 3D.' : `Ouverture 2D (repli : ${run.reason}).`;
  reveal.dataset.mode = mode;
  reveal.hidden = false;
  $('.g3d-demo__again').focus();
}

$('.g3d-demo__close').addEventListener('click', close);
$('.g3d-demo__again').addEventListener('click', close);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !stage.hidden) close();
});

const direct = params.get('variant');
if (GIFT_VARIANTS.includes(direct)) {
  const i = GIFT_VARIANTS.indexOf(direct);
  open(direct, `${i + 1} déc.`, grid.children[i].firstElementChild);
}
