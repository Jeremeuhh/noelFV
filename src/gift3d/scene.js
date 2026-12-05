// Scène de l'ouverture 3D, chargée à la demande par gift3d.js (voir le contrat là-bas).
//
// Le modèle et ses clips viennent de Blender (blender/gift3d.py) : idle (flottement), shake
// (impatience, au toucher) et open. Le début de open (jusqu'à pullEnd) est piloté par le geste :
// le doigt tire le nœud vers le haut ; relâché assez haut, le clip continue seul (le nœud se
// défait, le ruban glisse, le couvercle saute, la lumière jaillit), sinon il revient en
// rebondissant. Ici s'ajoutent les papiers de la variante, la lumière, les étincelles, les
// confettis, le son et la caméra.
import {
  AdditiveBlending,
  AnimationMixer,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  LoopOnce,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  Points,
  PointsMaterial,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import confetti from 'canvas-confetti';
import { createSound } from '../booster/sound.js';
import { gyroNeedsPermission } from '../booster/tilt.js';
import { Gift3DUnavailable } from './gift3d.js';
import { C, paintBeam, paintRadial, paintTag, paintTile, paintTwine, paperFor, periodOf } from './papers.js';
import modelUrl from './assets/gift.glb?url';
import './gift3d.css';

const THRESHOLD = 0.55; // part du geste au-delà de laquelle le relâcher ouvre le paquet
const AUTO_PULL = 0.25; // s : tirage automatique du bouton Ouvrir
const FADE_OUT = 300; // ms : fondu final de la couche (voir .g3d.is-out)
const COLORS = [C.gold, C.red, C.green, C.cream, C.gold2];
const TAG_FONT = '"Noel Titres", Georgia, serif';
const SPEAKER = '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/>';

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const mix = (a, b, k) => a + (b - a) * k;
const seg = (t, a, b) => clamp01((t - a) / (b - a));
const smooth = (x) => x * x * (3 - 2 * x);
const easeOut = (x, p = 3) => 1 - (1 - clamp01(x)) ** p;
const easeBack = (x, s = 1.6) => 1 + (s + 1) * (clamp01(x) - 1) ** 3 + s * (clamp01(x) - 1) ** 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MARKUP = `
  <canvas class="g3d__scene" aria-hidden="true"></canvas>
  <div class="g3d__flash" aria-hidden="true"></div>
  <canvas class="g3d__confetti" aria-hidden="true"></canvas>
  <button type="button" class="g3d__mute" aria-pressed="false" title="Couper le son">
    <svg class="g3d__i-on" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${SPEAKER}<path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
    <svg class="g3d__i-off" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${SPEAKER}<path d="M16.5 9.5l5 5m0-5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
    <span class="sr-only">Couper le son</span>
  </button>
  <div class="g3d__ui">
    <div class="g3d__meter" role="progressbar" aria-label="Ruban tiré" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div>
    <p class="g3d__hint"></p>
    <button type="button" class="btn primary g3d__open">Ouvrir</button>
  </div>
  <p class="g3d__live sr-only" aria-live="polite"></p>`;

export async function play(stage, options = {}) {
  const { variant, label = '', onOpened, signal, allowSoftware = false } = options;
  const timeScale = options.timeScale > 0 ? options.timeScale : 1;
  const paper = paperFor(variant);
  const coarse = matchMedia('(pointer: coarse)').matches;

  // Tout ce qui est créé ici est libéré par cleanup(), quoi qu'il arrive.
  const listeners = new AbortController();
  const on = (target, type, fn, opts = {}) => target.addEventListener(type, fn, { ...opts, signal: listeners.signal });
  const owned = new Set();
  const own = (x) => (owned.add(x), x);
  let renderer = null;
  let envTarget = null;
  let model = null;
  let mixer = null;
  let resizer = null;
  let fire = null;
  let sound = null;

  const root = document.createElement('div');
  root.className = 'g3d';
  root.dataset.state = 'loading';
  root.tabIndex = -1;
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', label ? `Cadeau du ${label}` : 'Cadeau');
  root.innerHTML = MARKUP;
  if (getComputedStyle(stage).position === 'static') root.classList.add('g3d--fixed');
  const $ = (sel) => root.querySelector(sel);
  const ui = $('.g3d__ui');
  const meter = $('.g3d__meter');
  const hint = $('.g3d__hint');
  const openBtn = $('.g3d__open');
  const muteBtn = $('.g3d__mute');
  const live = $('.g3d__live');
  const restHint = coarse ? 'Glisse vers le haut pour tirer le ruban' : 'Tire le ruban vers le haut, ou appuie sur Ouvrir';
  hint.textContent = 'Préparation du cadeau…';
  stage.append(root);

  let settle;
  const finished = new Promise((resolve, reject) => (settle = { resolve, reject }));
  finished.catch(() => {}); // une annulation pendant le chargement est rejetée plus bas
  const aborted = () => signal.reason ?? new DOMException('Ouverture annulée.', 'AbortError');
  if (signal) on(signal, 'abort', () => settle.reject(aborted()));

  function cleanup() {
    listeners.abort();
    renderer?.setAnimationLoop(null);
    resizer?.disconnect();
    fire?.reset();
    sound?.destroy();
    if (mixer) {
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
    }
    model?.traverse((o) => {
      o.geometry?.dispose();
      for (const m of [].concat(o.material ?? [])) m.dispose();
    });
    for (const x of owned) x.dispose();
    envTarget?.dispose();
    if (renderer) {
      renderer.dispose();
      renderer.forceContextLoss();
    }
    root.remove();
  }

  try {
    // --- Chargement : le modèle et la police de l'étiquette en parallèle ---
    const font = Promise.race([document.fonts?.load(`64px ${TAG_FONT}`).catch(() => {}), sleep(800)]);
    let gltf;
    try {
      const response = await fetch(modelUrl, { signal });
      if (!response.ok) throw new Error(`Modèle 3D : HTTP ${response.status}`);
      gltf = await new GLTFLoader().parseAsync(await response.arrayBuffer(), '');
      signal?.throwIfAborted();
      const canvas = $('.g3d__scene');
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer = new WebGLRenderer({ canvas, alpha: true, antialias: dpr < 2, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: !allowSoftware });
      renderer.setPixelRatio(dpr);
      renderer.toneMapping = NeutralToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.setClearColor(0x000000, 0);
      await Promise.race([font, finished]);
    } catch (err) {
      if (signal?.aborted) throw aborted();
      throw new Gift3DUnavailable('load', 'Chargement de la 3D impossible.', { cause: err });
    }

    // --- Scène, lumières et reflets (RoomEnvironment filtré par PMREM) ---
    const scene = new Scene();
    const pmrem = new PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    envTarget = pmrem.fromScene(room, 0.04);
    room.dispose();
    pmrem.dispose();
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.85;
    const camera = new PerspectiveCamera(32, 1, 0.1, 60);
    const key = new DirectionalLight(0xfff1dc, 1.8);
    key.position.set(2.2, 4, 3.2);
    const rim = new DirectionalLight(0xcfe0ff, 0.7);
    rim.position.set(-3, 2.5, -2.5);
    scene.add(key, rim);

    model = gltf.scene;
    const meta = { uvScale: 0.25, height: 0.78, pullEnd: 0.4, lidPop: 0.66, end: 1.9, ...model.userData.gift3d };
    const node = (name) => {
      const o = model.getObjectByName(name);
      if (!o) throw new Gift3DUnavailable('load', `Modèle 3D : nœud ${name} absent.`);
      return o;
    };

    // --- Forme de la variante : boîte ou ronde, haute ou plate ---
    const k = paper.height;
    const boxHeight = meta.height * k;
    node('Body').scale.y = k;
    node('Top').position.y = boxHeight;
    const round = paper.shape === 'round';
    node('BaseBox').visible = node('LidBox').visible = !round;
    node('BaseRound').visible = node('LidRound').visible = round;
    node('Sprig').visible = node('Berries').visible = Boolean(paper.sprig);
    const twine = paper.ribbon.kind === 'twine';
    if (twine) {
      // Ficelle : rubans amincis dans le sens de leur largeur, sans pans.
      for (const [name, axis] of [['BandBaseA', 'x'], ['BandLidA', 'x'], ['BandBaseB', 'z'], ['BandLidB', 'z'], ['KnotMesh', 'z'], ['LoopLMesh', 'z'], ['LoopRMesh', 'z']]) {
        node(name).scale[axis] *= 0.28;
      }
      node('TailL').visible = node('TailR').visible = false;
    }

    // --- Matériaux : papier peint au runtime, ruban satiné, métallique ou ficelle ---
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const texture = (source, { repeat, srgb = true } = {}) => {
      const t = own(new CanvasTexture(source));
      t.flipY = false; // UV glTF : origine en haut à gauche
      if (srgb) t.colorSpace = SRGBColorSpace;
      if (repeat) {
        t.wrapS = t.wrapT = RepeatWrapping;
        t.repeat.set(...repeat);
      }
      t.anisotropy = maxAniso;
      return t;
    };
    const [pu, pv] = periodOf(paper);
    const lidPaper = texture(paintTile(paper), { repeat: [1 / (meta.uvScale * pu), 1 / (meta.uvScale * pv)] });
    const basePaper = own(lidPaper.clone()); // même image, motif compensé de l'étirement en hauteur
    basePaper.repeat.y *= k;
    const paperMaterial = (map) => own(new MeshPhysicalMaterial({
      map, roughness: paper.matte ? 0.88 : 0.42, clearcoat: paper.matte ? 0 : 0.35, clearcoatRoughness: 0.3,
    }));
    const glowColor = new Color('#ffb84d');
    const mats = {
      paperBase: paperMaterial(basePaper),
      paperLid: paperMaterial(lidPaper),
      inside: own(new MeshStandardMaterial({ color: '#e9cf9a', roughness: 0.85, emissive: glowColor, emissiveIntensity: 0 })),
      ribbon: own(
        paper.ribbon.kind === 'metal'
          ? new MeshPhysicalMaterial({ color: paper.ribbon.color, metalness: 1, roughness: 0.26, clearcoat: 0.4, clearcoatRoughness: 0.15 })
          : twine
            ? new MeshStandardMaterial({ map: texture(paintTwine(), { repeat: [48, 1] }), roughness: 0.95 })
            : new MeshPhysicalMaterial({
                color: paper.ribbon.color, roughness: 0.32, sheen: 1, sheenRoughness: 0.3,
                sheenColor: new Color(paper.ribbon.color).lerp(new Color('#ffffff'), 0.55), clearcoat: 0.6, clearcoatRoughness: 0.18,
              }),
      ),
      thread: own(twine ? new MeshStandardMaterial({ color: C.brown, roughness: 0.95 }) : new MeshPhysicalMaterial({ color: C.gold, metalness: 1, roughness: 0.3 })),
      tag: own(new MeshStandardMaterial({ map: texture(paintTag(label, TAG_FONT, meta.tag)), roughness: 0.75 })),
      glow: own(new MeshBasicMaterial({ map: texture(paintBeam(false), { srgb: false }), color: '#ffc85e', transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide })),
      rays: own(new MeshBasicMaterial({ map: texture(paintBeam(true), { srgb: false }), color: '#ffe7a6', transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide })),
      core: own(new MeshBasicMaterial({ map: texture(paintRadial([[0, '#fff4c8'], [0.4, '#f2b84b'], [1, 'rgba(230,150,40,0)']])), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, toneMapped: false })),
      sprig: own(new MeshStandardMaterial({ color: C.green, roughness: 0.6 })),
      berry: own(new MeshPhysicalMaterial({ color: C.red, roughness: 0.25, clearcoat: 1 })),
    };
    const inBody = (o) => {
      for (let p = o; p; p = p.parent) if (p.name === 'Body') return true;
      return false;
    };
    model.traverse((o) => {
      if (!o.isMesh) return;
      const name = o.material.name;
      o.material.dispose();
      o.material = {
        Paper: inBody(o) ? mats.paperBase : mats.paperLid,
        Inside: mats.inside, Ribbon: mats.ribbon, Thread: mats.thread, Tag: mats.tag, Glow: mats.glow,
        Rays: mats.rays, Core: mats.core, Sprig: mats.sprig, Berry: mats.berry,
      }[name] ?? mats.paperLid;
      if (name === 'Glow' || name === 'Rays' || name === 'Core') o.renderOrder = 2;
    });

    // --- Mise en place : pivot (suit le pointeur), apparition, ombre douce au sol ---
    const center = boxHeight * 0.55;
    const pivot = new Group();
    const intro = new Group();
    pivot.position.y = center;
    model.position.y = -center;
    intro.add(model);
    pivot.add(intro);
    scene.add(pivot);
    const shadow = new Mesh(
      own(new PlaneGeometry(1, 1)),
      own(new MeshBasicMaterial({ map: texture(paintRadial([[0, 'rgba(20,10,0,.5)'], [0.5, 'rgba(20,10,0,.22)'], [1, 'rgba(20,10,0,0)']])), transparent: true, depthWrite: false })),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -0.2;
    scene.add(shadow);

    // Lumière dans la boîte : éclaire l'intérieur, le dessous du couvercle et le nœud.
    const inner = new PointLight(0xffc45e, 0, 3.5, 1.6);
    inner.position.y = boxHeight * 0.5;
    node('Shake').add(inner);

    // Étincelles : des points additifs qui jaillissent de la boîte (couleur -> noir = fondu).
    const SPARKS = 160;
    const sparkPos = new Float32Array(SPARKS * 3);
    const sparkCol = new Float32Array(SPARKS * 3);
    const sparkVel = new Float32Array(SPARKS * 3);
    const sparkBase = new Float32Array(SPARKS * 3);
    const sparkAge = new Float32Array(SPARKS).fill(1);
    const sparkLife = new Float32Array(SPARKS).fill(1);
    const sparkGeo = own(new BufferGeometry());
    sparkGeo.setAttribute('position', new BufferAttribute(sparkPos, 3));
    sparkGeo.setAttribute('color', new BufferAttribute(sparkCol, 3));
    const sparks = new Points(sparkGeo, own(new PointsMaterial({
      size: 0.075, map: texture(paintRadial([[0, '#ffffff'], [0.25, 'rgba(255,240,200,.9)'], [1, 'rgba(255,200,100,0)']])),
      vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
    })));
    sparks.frustumCulled = false;
    sparks.renderOrder = 3;
    node('Top').add(sparks);
    let sparkSeed = 1;
    const rand = () => ((sparkSeed = (sparkSeed * 16807) % 2147483647) / 2147483647);
    const sparkColors = [new Color('#fff6d8'), new Color('#ffd27a'), new Color('#ffe9a8'), new Color(C.gold)];
    function emit(count) {
      for (let i = 0; i < SPARKS && count > 0; i++) {
        if (sparkAge[i] < sparkLife[i]) continue;
        count--;
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * 0.32;
        sparkPos.set([Math.cos(a) * r, 0.02, Math.sin(a) * r], i * 3);
        const out = 0.4 + rand() * 0.9;
        sparkVel.set([Math.cos(a) * out, 1.6 + rand() * 2.6, Math.sin(a) * out], i * 3);
        const c = sparkColors[i % sparkColors.length];
        sparkBase.set([c.r, c.g, c.b], i * 3);
        sparkAge[i] = 0;
        sparkLife[i] = 0.8 + rand() * 0.9;
      }
    }
    function stepSparks(dt) {
      for (let i = 0; i < SPARKS; i++) {
        const j = i * 3;
        if (sparkAge[i] >= sparkLife[i]) {
          sparkCol[j] = sparkCol[j + 1] = sparkCol[j + 2] = 0;
          continue;
        }
        sparkAge[i] += dt;
        sparkVel[j + 1] -= 1.9 * dt;
        for (let a = 0; a < 3; a++) sparkPos[j + a] += sparkVel[j + a] * dt;
        const fade = Math.max(0, 1 - sparkAge[i] / sparkLife[i]) * (0.75 + 0.25 * Math.sin(sparkAge[i] * 40 + i));
        for (let a = 0; a < 3; a++) sparkCol[j + a] = sparkBase[j + a] * fade;
      }
      sparkGeo.attributes.position.needsUpdate = true;
      sparkGeo.attributes.color.needsUpdate = true;
    }

    // --- Clips Blender ---
    mixer = new AnimationMixer(model);
    const clip = (name) => {
      const c = gltf.animations.find((a) => a.name === name);
      if (!c) throw new Gift3DUnavailable('load', `Modèle 3D : clip ${name} absent.`);
      return c;
    };
    const idle = mixer.clipAction(clip('idle'));
    const shake = mixer.clipAction(clip('shake')).setLoop(LoopOnce, 1);
    const open = mixer.clipAction(clip('open')).setLoop(LoopOnce, 1);
    open.clampWhenFinished = true;
    idle.play();
    const giftNode = node('Gift');
    const glowNode = node('Glow');
    const rays = node('Rays');
    const top = node('Top');

    // --- Caméra : le paquet entier tient dans la zone libre, entre les boutons du haut et la jauge ---
    const view = { dist: 4 };
    const TOP_BAR = 60; // Fermer / son
    function layout() {
      const w = root.clientWidth || 1;
      const h = root.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const free = Math.max(h * 0.45, h - TOP_BAR - ui.offsetHeight);
      const radius = 0.92 + 0.3 * Math.max(0, k - 1);
      const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
      const vHalf = Math.atan(tanHalf * (free / h));
      const hHalf = Math.atan(tanHalf * camera.aspect);
      view.dist = radius / Math.sin(Math.min(vHalf, hHalf));
      // Décale le centre optique au milieu de la zone libre (le paquet monte au-dessus des boutons).
      camera.setViewOffset(w, h, 0, h / 2 - (TOP_BAR + free / 2), w, h);
      camera.updateProjectionMatrix();
    }
    const camFrom = new Vector3();
    const camAt = new Vector3();
    function placeCamera(dolly) {
      // Avant : 17° au-dessus du paquet ; à l'ouverture, la caméra monte et regarde dans la boîte.
      const elev = (mix(17, 38, dolly) * Math.PI) / 180;
      const dist = view.dist * mix(1, 0.78, dolly);
      camAt.set(0, mix(center, boxHeight + 0.15, dolly), 0);
      camFrom.set(0, camAt.y + Math.sin(elev) * dist, Math.cos(elev) * dist);
      camera.position.copy(camFrom);
      camera.lookAt(camAt);
    }
    layout();
    placeCamera(0);
    resizer = new ResizeObserver(layout);
    resizer.observe(root);

    // --- Son (réglage partagé avec le booster) ---
    sound = createSound();
    const syncMute = () => muteBtn.setAttribute('aria-pressed', String(sound.muted));
    syncMute();
    on(muteBtn, 'click', () => {
      sound.setMuted(!sound.muted);
      syncMute();
    });
    for (const type of ['pointerdown', 'pointerup', 'keydown']) on(root, type, () => sound.unlock(), { capture: true });

    // --- Confettis (sans worker : il naîtrait d'une URL blob:, que le CSP refuse) ---
    fire = confetti.create($('.g3d__confetti'), { resize: true, useWorker: false, disableForReducedMotion: true });
    function burst() {
      const p = top.getWorldPosition(new Vector3()).project(camera);
      const origin = { x: (p.x + 1) / 2, y: (1 - p.y) / 2 };
      const base = { colors: COLORS, ticks: 220, scalar: 0.9, origin, shapes: ['square', 'circle'], disableForReducedMotion: true };
      fire({ ...base, particleCount: 55, angle: 60, spread: 60, startVelocity: 48 });
      fire({ ...base, particleCount: 55, angle: 120, spread: 60, startVelocity: 48 });
      fire({ ...base, particleCount: 40, angle: 90, spread: 110, startVelocity: 58 });
    }

    // --- États et geste ---
    let state = 'loading';
    let pull = 0;
    let drag = null;
    let snap = null;
    let auto = null;
    let popped = false;
    let flashed = false;
    let lastTear = 0;
    const aim = { x: 0, y: 0 };
    const setState = (s) => {
      state = s;
      root.dataset.state = s;
    };
    function setPull(v) {
      pull = clamp01(v);
      open.paused = true;
      open.play();
      open.time = pull * meta.pullEnd;
      meter.style.setProperty('--pull', pull.toFixed(3));
      meter.setAttribute('aria-valuenow', String(Math.round(pull * 100)));
    }
    function rest() {
      open.stop();
      pull = 0;
      meter.style.setProperty('--pull', '0');
      meter.setAttribute('aria-valuenow', '0');
    }
    function release() {
      if (state === 'opening' || state === 'done') return;
      setState('opening');
      drag = snap = auto = null;
      shake.stop();
      setPull(Math.max(pull, 0.001));
      open.paused = false;
      idle.fadeOut(0.45);
      aim.x = aim.y = 0;
      sound.rip();
      hint.textContent = '';
      live.textContent = 'Le ruban est tiré, le paquet s’ouvre.';
      root.focus({ preventScroll: true }); // le bouton Ouvrir disparaît : le focus reste dans la couche
    }
    function snapBack() {
      setState('ready');
      snap = { from: pull, t: 0 };
      hint.textContent = pull > 0.15 ? 'Encore un peu plus haut !' : restHint;
    }
    function tease() {
      if (state !== 'ready') return;
      shake.reset().play();
      hint.textContent = restHint;
      root.classList.remove('is-nudge');
      void root.offsetWidth; // relance l'animation CSS du conseil
      root.classList.add('is-nudge');
    }

    on(openBtn, 'click', () => {
      if (state !== 'ready') return;
      setState('pulling');
      snap = null;
      auto = { from: pull, t: 0 };
    });

    const gestureArea = (e) => !e.target.closest('button');
    on(root, 'pointerdown', (e) => {
      if (e.button !== 0 || !gestureArea(e) || (state !== 'ready' && state !== 'pulling') || auto || drag) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), from: pull, moved: false, vy: 0, lastY: e.clientY, lastT: performance.now() };
      try {
        root.setPointerCapture(e.pointerId);
      } catch {
        // pointeur déjà relâché : le pointerup arrivera quand même sur la couche
      }
      shake.stop();
      snap = null;
      setState('pulling');
    });
    on(root, 'pointermove', (e) => {
      const r = root.getBoundingClientRect();
      if (e.pointerType !== 'touch' || drag) {
        aim.x = clamp01((e.clientX - r.left) / r.width) * 2 - 1;
        aim.y = clamp01((e.clientY - r.top) / r.height) * 2 - 1;
      }
      if (!drag || e.pointerId !== drag.id) return;
      if (e.pointerType === 'mouse' && e.buttons === 0) return cancelDrag(e); // relâché hors de vue
      const now = performance.now();
      drag.vy = (drag.lastY - e.clientY) / Math.max(1, now - drag.lastT); // px/ms vers le haut
      drag.lastY = e.clientY;
      drag.lastT = now;
      const dy = drag.y - e.clientY;
      if (Math.abs(dy) > 8 || Math.abs(e.clientX - drag.x) > 8) drag.moved = true;
      const before = pull;
      setPull(drag.from + dy / (r.height * 0.3));
      hint.textContent = pull > 0.05 ? 'Tire encore…' : restHint;
      if (pull > before + 0.015 && now - lastTear > 55) {
        lastTear = now;
        sound.tear(Math.min(1, drag.vy));
      }
      if (pull >= 1) release();
    });
    const endDrag = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const { moved, t, vy } = drag;
      drag = null;
      if (gyroNeedsPermission() && !gyroAsked) {
        gyroAsked = true; // dans le geste, comme l'exige iOS
        window.DeviceOrientationEvent.requestPermission().catch(() => {});
      }
      if (pull >= THRESHOLD || (vy > 1.1 && pull > 0.2)) release();
      else if (!moved && performance.now() - t < 400) {
        setState('ready');
        rest();
        tease();
      } else snapBack();
    };
    // Geste interrompu (appel, geste système, bouton relâché hors de vue) : le ruban revient, rien ne s'ouvre.
    const cancelDrag = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag = null;
      snapBack();
    };
    let gyroAsked = false;
    on(root, 'pointerup', endDrag);
    on(root, 'pointercancel', cancelDrag);
    on(root, 'pointerleave', (e) => {
      if (e.pointerType !== 'touch' && !drag) aim.x = aim.y = 0;
    });

    // Gyroscope (même logique que src/booster/tilt.js) : le neutre suit lentement le téléphone.
    let gyroBase = null;
    on(window, 'deviceorientation', (e) => {
      if (e.beta == null || e.gamma == null || drag || state === 'opening') return;
      let { beta, gamma } = e;
      const angle = screen.orientation?.angle ?? window.orientation ?? 0;
      if (angle === 90) [beta, gamma] = [-gamma, beta];
      else if (angle === 270 || angle === -90) [beta, gamma] = [gamma, -beta];
      gyroBase = gyroBase == null ? beta : gyroBase + (beta - gyroBase) * 0.015;
      aim.x = Math.max(-1, Math.min(1, gamma / 25));
      aim.y = Math.max(-1, Math.min(1, (beta - gyroBase) / 18));
    });

    // Après le saut du couvercle, onOpened est déjà parti : on résout plutôt que de rejouer en 2D.
    const fail = (err) => (popped ? settle.resolve() : settle.reject(err));
    on(renderer.domElement, 'webglcontextlost', () => fail(new Gift3DUnavailable('webgl', 'Contexte WebGL perdu.')));

    // --- Boucle de rendu (en pause quand l'onglet est caché) ---
    let last = 0;
    let introT = 0;
    let shown = 0;
    function frame(now) {
      try {
        step(now);
      } catch (err) {
        renderer.setAnimationLoop(null);
        fail(new Gift3DUnavailable('runtime', 'Animation 3D interrompue.', { cause: err }));
      }
    }
    function step(now) {
      // Plafond large : après un à-coup (compilation, appareil lent), l'animation rattrape l'horloge
      // et finit en moins de 3 s ; un onglet caché ne crée pas de saut, la boucle y est en pause.
      const dt = last ? Math.min((now - last) / 1000, 1 / 4) * timeScale : 0;
      last = now;

      if (auto) {
        auto.t += dt;
        setPull(mix(auto.from, 1, smooth(clamp01(auto.t / AUTO_PULL))));
        if (auto.t >= AUTO_PULL) release();
      } else if (snap) {
        // Retour élastique : le ruban revient en rebondissant, de moins en moins.
        snap.t += dt;
        if (snap.t > 0.7) {
          snap = null;
          rest();
        } else setPull(snap.from * Math.exp(-6 * snap.t) * Math.abs(Math.cos(13 * snap.t)));
      }

      introT += dt;
      const appear = clamp01(introT / 0.9);
      intro.position.y = -1.3 * (1 - easeBack(appear));
      intro.rotation.y = -0.9 * (1 - easeOut(appear));
      intro.scale.setScalar(mix(0.55, 1, easeOut(appear)));

      const follow = 1 - Math.exp(-dt * 7);
      const opening = state === 'opening' || state === 'done';
      pivot.rotation.y += ((opening ? 0 : aim.x * 0.5) - pivot.rotation.y) * follow;
      pivot.rotation.x += ((opening ? 0 : aim.y * 0.2) - pivot.rotation.x) * follow;

      mixer.update(dt);

      const t = opening ? open.time : 0;
      const glow = Math.min(1.2, glowNode.scale.y);
      mats.glow.opacity = 0.75 * Math.min(1, glow);
      mats.rays.opacity = 0.55 * Math.min(1, glow) * (0.85 + 0.15 * Math.sin(now / 90));
      mats.core.opacity = 0.55 * Math.min(1, glow);
      mats.inside.emissiveIntensity = 0.45 * Math.min(1, glow);
      inner.intensity = 5 * Math.min(1, glow);
      rays.rotation.y += dt * 0.5;
      const float = giftNode.position.y;
      shadow.scale.setScalar((1.9 + 0.3 * float) * mix(0.6, 1, easeOut(appear)));
      shadow.material.opacity = mix(1, 0.75, clamp01(float * 10)) * easeOut(appear);
      placeCamera(opening ? smooth(seg(t, meta.lidPop, meta.end)) : 0);

      if (opening && !popped && t >= meta.lidPop) {
        popped = true;
        live.textContent = 'Le paquet est ouvert !';
        (async () => onOpened?.())().catch((err) => console.warn('gift3d : onOpened a échoué', err));
        emit(120);
        burst();
        sound.chime();
      }
      if (popped && t < meta.end - 0.3) emit(Math.round(dt * 90));
      stepSparks(dt);
      if (opening && !flashed && t >= meta.end - 0.45) {
        flashed = true;
        root.classList.add('is-flash');
      }
      if (opening && state !== 'done' && t >= meta.end - 1e-3) {
        setState('done');
        root.classList.add('is-out');
        setTimeout(() => settle.resolve(), FADE_OUT + 20);
      }

      renderer.render(scene, camera);
      if (!shown) {
        shown = 1;
        root.classList.add('is-shown');
      }
    }
    on(document, 'visibilitychange', () => {
      if (document.hidden) renderer.setAnimationLoop(null);
      else if (state !== 'loading') {
        last = 0;
        renderer.setAnimationLoop(frame);
      }
    });

    // Shaders compilés avant la première image : pas d'à-coup à l'apparition ni à l'ouverture.
    // En course avec finished : une annulation ou une perte de contexte n'attend pas la compilation.
    if (renderer.extensions.has('KHR_parallel_shader_compile')) await Promise.race([renderer.compileAsync(scene, camera), finished]);
    else renderer.compile(scene, camera);
    signal?.throwIfAborted();
    setState('ready');
    hint.textContent = restHint;
    renderer.setAnimationLoop(document.hidden ? null : frame);
    openBtn.focus({ preventScroll: true });

    await finished;
  } catch (err) {
    if (signal?.aborted) throw aborted();
    if (err instanceof Gift3DUnavailable) throw err;
    throw new Gift3DUnavailable('load', 'Préparation de la 3D impossible.', { cause: err });
  } finally {
    cleanup();
  }
}
