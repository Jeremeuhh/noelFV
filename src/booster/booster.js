// Ouverture du cadeau à la manière d'un booster de cartes : on déchire la bande du haut,
// le paquet tombe, deux cartes sortent et se retournent.
//
// export function mountBooster(container, opts) -> { destroy() }
// opts = {
//   recipient: { name: string, wishes?: string },
//   event: { title: string, date?: string /* ISO */, place?: string, budget?: string, message?: string },
//   video: { url: string, posterUrl?: string, downloadUrl?: string, filename?: string },
//          // null, absent ou sans url : carte « Ta vidéo arrive bientôt », sans lecteur
//          // false : pas de carte vidéo, une seule carte (le prénom tiré)
//   alreadyOpened?: boolean,   // true : état déjà révélé, sans animation (avec un bouton « Rejouer l'ouverture »)
//   onOpened?: () => void      // appelé une seule fois à la fin de la première ouverture
// }
import { gsap } from 'gsap';
import confetti from 'canvas-confetti';
import './booster.css';
import { formatEventDate } from './format.js';
import { createPlayer } from './player.js';
import { createSound } from './sound.js';
import { bodyClip, createTearGesture, setClip, stripClip } from './tear.js';
import { template } from './template.js';
import { createTilt, gyroNeedsPermission } from './tilt.js';

const COLORS = ['#c99a2e', '#e9c46a', '#a3262a', '#fffdf8', '#2c6a50'];
const OPEN_AT = 0.7; // relâché au-delà de 70 %, le paquet finit de s'ouvrir
let count = 0;

// Vibrations : Android seulement (iOS Safari n'a pas navigator.vibrate).
const isAndroid = () => /Android/i.test(navigator.userAgent);
const buzz = (pattern) => {
  if (isAndroid() && typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
};

// Typographie française : espace insécable avant ! ? : ; et », après «.
const fr = (text) => String(text ?? '').replace(/ ([!?:;»])/g, '\u00a0$1').replace(/« /g, '«\u00a0');

// Point d'un rectangle, en fraction de la fenêtre (repère de canvas-confetti).
const at = (r, fx, fy) => ({ x: (r.left + r.width * fx) / innerWidth, y: (r.top + r.height * fy) / innerHeight });

export function mountBooster(container, opts = {}) {
  const recipient = opts.recipient ?? {};
  const event = opts.event ?? {};
  const solo = opts.video === false;
  const video = opts.video?.url ? opts.video : null;
  const id = `nc-booster-${++count}`;

  const root = document.createElement('section');
  root.className = 'nc-booster';
  root.tabIndex = -1;
  root.setAttribute('aria-label', 'Ton tirage');
  root.innerHTML = template(id);
  if (solo) {
    root.classList.add('nc-booster--solo');
    root.querySelector('.nc-card--video').remove();
  }
  const $ = (sel) => root.querySelector(sel);
  const $$ = (sel) => [...root.querySelectorAll(sel)];

  const stage = $('.nc-booster__stage');
  const pack = $('.nc-pack');
  const lid = $('.nc-pack__lid');
  const torn = $('.nc-pack__strip--torn');
  const rest = $('.nc-pack__strip--rest');
  const tearline = $('.nc-pack__tearline');
  const spark = $('.nc-pack__spark');
  const gap = $('.nc-pack__gap');
  const glow = $('.nc-booster__glow');
  const cardsWrap = $('.nc-booster__cards');
  const cards = $$('.nc-card');
  const inners = $$('.nc-card__inner');
  const shines = $$('.nc-card__shine');
  const openBtn = $('.nc-booster__open');
  const muteBtn = $('.nc-booster__mute');
  const gyroBtn = $('.nc-booster__gyro');
  const live = $('.nc-booster__live');
  const title = $('.nc-card__title');
  const playBtn = $('.nc-card__play');

  // --- Contenu : toujours en textContent ---
  const name = String(recipient.name ?? '').trim() || 'ton destinataire';
  $('.nc-pack__tag-event').textContent = fr(event.title);
  $('.nc-card__name').textContent = name;
  const wishes = String(recipient.wishes ?? '').trim();
  const wishesEl = $('.nc-card__wishes');
  wishesEl.textContent = wishes ? fr(wishes) : 'Pas d’envie précisée\u00a0: à toi de jouer.';
  wishesEl.classList.toggle('is-empty', !wishes);
  $('.nc-card__event-title').textContent = fr(event.title) || 'Le jour J';
  const dl = $('.nc-card__dl');
  for (const [label, value] of [['Quand', formatEventDate(event.date)], ['Où', event.place], ['Budget', event.budget]]) {
    if (!value) continue;
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = fr(value);
    dl.append(dt, dd);
  }
  if (!dl.childElementCount) dl.remove();
  if (event.message) $('.nc-card__msg').textContent = fr(event.message);
  else $('.nc-card__msg').remove();

  if (video) {
    $('.nc-card__soon').remove();
    if (video.posterUrl) $('.nc-card__poster img').src = video.posterUrl;
    else $('.nc-card__poster').remove();
  } else {
    playBtn?.remove();
    $('.nc-card__note')?.remove();
    $('.nc-player').remove();
  }

  container.append(root);
  setClip($('.nc-pack__body'), bodyClip());

  // --- Préférences : mouvement réduit, son, gyroscope ---
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => motion.matches;
  const sound = createSound();
  const tilt = createTilt({
    stage,
    pack,
    tilt: $('.nc-pack__tilt'),
    foil: $('.nc-pack__foil > i'),
    sheen: $('.nc-pack__sheen > i'),
    glare: $('.nc-pack__glare > i'),
    shadow: $('.nc-pack__shadow'),
    onGyro: () => {
      gyroBtn.hidden = true;
    },
  });
  const player = video ? createPlayer({ dialog: $('.nc-player'), trigger: playBtn, video, reduced }) : null;

  const syncMute = () => muteBtn.setAttribute('aria-pressed', String(sound.muted));
  syncMute();
  muteBtn.addEventListener('click', () => {
    sound.setMuted(!sound.muted);
    syncMute();
  });
  gyroBtn.addEventListener('click', async () => {
    const granted = await tilt.requestGyro(); // appelé pendant le geste, comme l'exige iOS
    gyroBtn.hidden = true;
    if (!granted) live.textContent = 'L’inclinaison n’est pas autorisée : le paquet reste à plat.';
  });
  // Le son se déverrouille au premier geste (souris, doigt ou clavier).
  const unlock = () => sound.unlock();
  for (const type of ['pointerdown', 'pointerup', 'keydown']) root.addEventListener(type, unlock, true);

  // --- États : closed -> tearing -> opening -> revealed ---
  let state = '';
  let tl = null;
  let spring = null;
  let progress = 0;
  let tearDir = 1; // sens de la dernière déchirure, gardé pendant le retour élastique
  let packW = 0;
  let quarter = 0;
  let lastGrain = 0;
  let fired = false;

  function setState(next) {
    state = next;
    root.dataset.state = next;
    const hidden = next !== 'revealed';
    cardsWrap.toggleAttribute('inert', hidden);
    if (hidden) cardsWrap.setAttribute('aria-hidden', 'true');
    else cardsWrap.removeAttribute('aria-hidden');
  }

  // Progression de la déchirure, de 0 à 1, dans le sens dir (1 : vers la droite, -1 : vers la gauche).
  // Le morceau arraché pivote autour du point de déchirure ; le reste tient encore au paquet.
  function setProgress(p, dir) {
    progress = p;
    tearDir = dir;
    const cut = dir > 0 ? p : 1 - p;
    setClip(torn, dir > 0 ? stripClip(0, cut) : stripClip(cut, 1));
    setClip(rest, dir > 0 ? stripClip(cut, 1) : stripClip(0, cut));
    torn.style.transformOrigin = `${(cut * 100).toFixed(2)}% 100%`;
    torn.style.transform = p > 0 ? `rotate(${(dir * (1.5 + p * 7)).toFixed(2)}deg)` : '';
    tearline.style.transformOrigin = dir > 0 ? 'left center' : 'right center';
    tearline.style.transform = `scaleX(${p.toFixed(3)})`;
    spark.style.transform = `translate3d(${(cut * (packW || pack.offsetWidth)).toFixed(1)}px, 0, 0)`;
    spark.style.opacity = p > 0 && p < 1 ? '1' : '0';
    gap.style.opacity = Math.min(1, p * 1.4).toFixed(3);
    glow.style.opacity = (0.35 + p * 0.45).toFixed(3);
  }

  const gesture = createTearGesture($('.nc-pack__tearzone'), {
    getWidth: () => pack.offsetWidth,
    onStart() {
      if (state !== 'closed') return false;
      spring?.kill();
      setProgress(0, tearDir); // un retour élastique interrompu repart de zéro
      packW = pack.offsetWidth;
      quarter = 0;
      setState('tearing');
      return true;
    },
    onMove(p, dir, e) {
      if (state !== 'tearing') return;
      const step = p - progress;
      setProgress(p, dir);
      tilt.aimAt(e.clientX, e.clientY);
      const now = performance.now();
      if (step > 0.004 && now - lastGrain > 35) {
        lastGrain = now;
        sound.tear(Math.min(1, step * 12));
      }
      const q = Math.floor(p * 4);
      if (q > quarter) {
        quarter = q;
        buzz(8);
      }
      if (p >= 1) open(dir);
    },
    onEnd(p, dir) {
      if (state !== 'tearing') return;
      if (p >= OPEN_AT) {
        open(dir);
        return;
      }
      setState('closed');
      tilt.aim(0, 0);
      const proxy = { p };
      spring = gsap.to(proxy, { p: 0, duration: 0.35, ease: 'power2.out', onUpdate: () => setProgress(proxy.p, dir) });
    },
  });

  // --- Ouverture ---
  let canvas = null;
  let fire = null;
  function burst(options) {
    if (reduced()) return;
    if (!fire) {
      canvas = document.createElement('canvas');
      canvas.className = 'nc-booster__confetti';
      canvas.setAttribute('aria-hidden', 'true');
      root.append(canvas);
      // Pas de worker : il serait créé depuis une URL blob:, que le CSP refuse.
      fire = confetti.create(canvas, { resize: true, useWorker: false, disableForReducedMotion: true });
    }
    fire({ colors: COLORS, ticks: 220, scalar: 0.9, shapes: ['square', 'circle'], ...options });
  }

  function celebrate() {
    const r = cards[0].getBoundingClientRect();
    burst({ particleCount: 45, angle: 60, spread: 55, startVelocity: 40, origin: at(r, 0.05, 0.3) });
    burst({ particleCount: 45, angle: 120, spread: 55, startVelocity: 40, origin: at(r, 0.95, 0.3) });
  }

  function open(dir = 1, auto = false) {
    if (state === 'opening' || state === 'revealed') return;
    spring?.kill();
    if (progress > 0) dir = tearDir; // une déchirure entamée continue dans son sens
    gesture.cancel();
    sound.unlock();
    tilt.setEnabled(false);
    live.textContent = '';
    if (root.contains(document.activeElement)) root.focus({ preventScroll: true });
    // Le paquet sort du flux sans bouger ; les cartes prennent leur place finale.
    pack.style.top = `${pack.offsetTop}px`;
    setState('opening');

    if (reduced()) {
      // Mouvement réduit : simple fondu, sans déchirure ni confettis.
      gsap.set(cards, { opacity: 0 });
      tl = gsap
        .timeline({ onComplete: finish })
        .to(pack, { opacity: 0, duration: 0.3 })
        .call(() => sound.chime())
        .to(cards, { opacity: 1, duration: 0.45, stagger: 0.12 });
      return;
    }

    const box = pack.getBoundingClientRect();
    const { width: W, height: H } = box;
    const starts = cards.map((card) => {
      const r = card.getBoundingClientRect();
      return {
        x: box.left + W / 2 - (r.left + r.width / 2),
        y: box.top + H / 2 - (r.top + r.height / 2),
        s: (W * 0.74) / r.width,
      };
    });
    // Les cartes attendent dans le paquet, face cachée.
    cards.forEach((card, i) => gsap.set(card, { x: starts[i].x, y: starts[i].y + H * 0.12, scale: starts[i].s }));
    gsap.set(inners, { rotationY: 180 });

    const proxy = { p: progress };
    tl = gsap.timeline({ onComplete: finish });
    tl.to(proxy, {
      p: 1,
      duration: auto ? 0.6 : (1 - progress) * 0.35,
      ease: auto ? 'power1.inOut' : 'none',
      onUpdate() {
        const step = proxy.p - progress;
        setProgress(proxy.p, dir);
        if (auto && step > 0.03) sound.tear(0.5);
      },
    })
      .addLabel('rip')
      .call(() => {
        sound.rip();
        buzz([20, 30, 45]);
        burst({ particleCount: 70, spread: 70, startVelocity: 32, origin: at(box, 0.5, 0.12) });
      }, null, 'rip')
      .to(lid, { x: dir * W * 0.9, y: -H * 0.3, rotation: dir * 26, opacity: 0, duration: 0.6, ease: 'power2.out' }, 'rip')
      .to([tearline, spark], { opacity: 0, duration: 0.2 }, 'rip')
      .to(glow, { opacity: 0.9, scale: 1.15, duration: 0.5 }, 'rip')
      .to(cards, { y: (i) => starts[i].y - H * 0.3, duration: 0.6, ease: 'power2.out', stagger: 0.07 }, 'rip+=0.12')
      .set(cardsWrap, { zIndex: 3 }, 'rip+=0.7')
      .to(pack, { y: H * 1.25, rotation: dir * -8, opacity: 0, duration: 0.55, ease: 'power2.in' }, 'rip+=0.7')
      .to(glow, { opacity: 0.35, scale: 1, duration: 0.8 }, 'rip+=0.8')
      .to(cards, { x: 0, y: 0, scale: 1, duration: 0.65, ease: 'power3.inOut', stagger: 0.08 }, 'rip+=0.85')
      .addLabel('flip', 'rip+=1.45')
      .to(inners, { rotationY: 0, duration: 0.6, ease: 'power2.inOut', stagger: 0.17 }, 'flip')
      .call(() => sound.flip(), null, 'flip')
      .call(() => sound.flip(), null, 'flip+=0.17')
      .fromTo(shines, { xPercent: -120 }, { xPercent: 120, duration: 0.9, ease: 'power2.inOut', stagger: 0.17 }, 'flip+=0.3')
      .call(() => {
        sound.chime();
        celebrate();
      }, null, 'flip+=0.45')
      .to({}, { duration: 0.25 });
  }

  const animated = () => [pack, lid, glow, cardsWrap, tearline, spark, ...cards, ...inners, ...shines];

  function finish() {
    tl = null;
    gsap.set(animated(), { clearProps: 'all' });
    setState('revealed');
    live.textContent = `Paquet ouvert\u00a0: tu offres un cadeau à ${name}.`;
    // Le focus va au titre, sauf si l'utilisateur est parti ailleurs dans la page entre-temps.
    const active = document.activeElement;
    if (!active || active === document.body || root.contains(active)) title.focus({ preventScroll: true });
    if (!opts.alreadyOpened && !fired) {
      fired = true;
      try {
        opts.onOpened?.();
      } catch (err) {
        console.error(err);
      }
    }
  }

  function replay() {
    tl?.kill();
    tl = null;
    spring?.kill();
    player?.close();
    live.textContent = '';
    gsap.set(animated(), { clearProps: 'all' });
    setState('closed');
    setProgress(0, 1);
    tilt.setEnabled(!reduced(), { instant: true });
    openBtn.focus({ preventScroll: true });
  }

  openBtn.addEventListener('click', () => open(1, true));
  $('.nc-booster__replay').addEventListener('click', replay);

  // iOS : le bouton n'apparaît que sur écran tactile, si le gyroscope reste muet faute d'autorisation.
  const coarse = matchMedia('(pointer: coarse)');
  let gyroTimer = 0;
  const onMotion = () => {
    root.dataset.motion = reduced() ? 'reduced' : 'full';
    tilt.setEnabled(!reduced() && (state === 'closed' || state === 'tearing'), { instant: true });
    gyroBtn.hidden = true;
    clearTimeout(gyroTimer);
    if (gyroNeedsPermission() && coarse.matches && !reduced()) {
      gyroTimer = setTimeout(() => {
        gyroBtn.hidden = tilt.gyroActive;
      }, 900);
    }
  };
  motion.addEventListener('change', onMotion);

  setState(opts.alreadyOpened ? 'revealed' : 'closed');
  setProgress(0, 1);
  onMotion();

  let destroyed = false;
  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      tl?.kill();
      spring?.kill();
      clearTimeout(gyroTimer);
      gsap.killTweensOf(animated());
      gesture.destroy();
      tilt.destroy();
      player?.destroy();
      sound.destroy();
      fire?.reset();
      motion.removeEventListener('change', onMotion);
      root.remove();
    },
  };
}
