// Ouverture d'une case du calendrier de l'Avent, en 2D : le paquet arrive, frétille, puis éclate
// dans un halo doré et quelques confettis. La version 3D pourra remplacer ce module à contrat égal.
//
// export async function playOpening(stage, { variant, label, onOpened }) -> Promise<void>
//   stage    : élément qui reçoit l'animation (la surimpression de la case) ; rendu vide à la fin
//   variant  : une valeur de GIFT_VARIANTS (src/decor/gifts.js)
//   label    : étiquette du paquet, ex. « 12 déc. »
//   onOpened : appelé une fois, à la fin ; la promesse se résout juste après
// Mouvement réduit : simple fondu, sans confettis. Un appui sur le paquet abrège l'animation.
import { gsap } from 'gsap';
import confetti from 'canvas-confetti';
import { giftSvg } from '../decor/gifts.js';

const COLORS = ['#c0392b', '#e9c46a', '#2c6a50', '#fffdf8'];

export async function playOpening(stage, { variant, label = '', onOpened } = {}) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wrap = document.createElement('div');
  wrap.className = 'adv-opening';
  const glow = document.createElement('div');
  glow.className = 'adv-opening__glow';
  const gift = document.createElement('button');
  gift.type = 'button';
  gift.className = 'adv-opening__gift';
  gift.setAttribute('aria-label', label ? `Ouverture du paquet du ${label}` : 'Ouverture du paquet');
  gift.innerHTML = giftSvg(variant, { size: null });
  const tag = document.createElement('p');
  tag.className = 'adv-opening__tag';
  tag.textContent = label;
  wrap.append(glow, gift, tag);
  stage.append(wrap);

  let fire = null;
  if (!reduced) {
    const canvas = document.createElement('canvas');
    canvas.className = 'adv-opening__confetti';
    canvas.setAttribute('aria-hidden', 'true');
    wrap.append(canvas);
    // Pas de worker : il serait créé depuis une URL blob:, que la CSP refuse.
    fire = confetti.create(canvas, { resize: true, useWorker: false, disableForReducedMotion: true });
  }

  const tl = gsap.timeline();
  if (reduced) {
    tl.fromTo(wrap, { opacity: 0 }, { opacity: 1, duration: 0.2 })
      .to(wrap, { opacity: 0, duration: 0.25, delay: 0.35 });
  } else {
    tl.fromTo(gift, { scale: 0.55, y: 40, opacity: 0 }, { scale: 1, y: 0, opacity: 1, duration: 0.55, ease: 'back.out(1.7)' })
      .fromTo(tag, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.3 }, '-=0.2')
      .to(gift, { rotation: 7, duration: 0.09, repeat: 5, yoyo: true, ease: 'sine.inOut', transformOrigin: '50% 90%' }, '+=0.15')
      .to(gift, { rotation: 0, scale: 0.92, duration: 0.12 })
      .addLabel('pop')
      .to(gift, { scale: 1.35, opacity: 0, duration: 0.4, ease: 'power2.in' }, 'pop')
      .to(tag, { opacity: 0, duration: 0.2 }, 'pop')
      .fromTo(glow, { scale: 0.2, opacity: 0 }, { scale: 1.6, opacity: 1, duration: 0.35, ease: 'power2.out' }, 'pop+=0.15')
      .call(() => {
        const r = wrap.getBoundingClientRect();
        const origin = { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight };
        fire?.({ particleCount: 90, spread: 75, startVelocity: 38, origin, colors: COLORS, ticks: 180, scalar: 0.9 });
      }, null, 'pop+=0.2')
      .to(glow, { opacity: 0, duration: 0.45 }, '+=0.15');
  }

  // Un appui abrège : on saute à la fin (les confettis déjà partis finissent leur chute).
  const skip = () => tl.progress(1);
  gift.addEventListener('click', skip);
  await new Promise((resolve) => tl.eventCallback('onComplete', resolve));
  if (fire) await new Promise((r) => setTimeout(r, 250));
  fire?.reset();
  tl.kill();
  wrap.remove();
  onOpened?.();
}
