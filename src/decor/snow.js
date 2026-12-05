// Neige légère sur un canvas fixe, derrière le contenu : visible sur le ciel de l'en-tête et entre
// les cartes, jamais par-dessus un texte. Peu de flocons sur mobile ; arrêt quand l'onglet est caché.

export function startSnow(density = 1) {
  const canvas = document.createElement('canvas');
  canvas.className = 'snow';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  const ctx = canvas.getContext('2d');
  let w = 0, h = 0, flakes = [], raf = 0, last = 0;

  const make = (y) => ({
    x: Math.random() * w,
    y: y ?? Math.random() * h,
    r: 1 + Math.random() * 2.2,
    vy: 14 + Math.random() * 22, // px par seconde
    sway: Math.random() * Math.PI * 2,
    a: 0.55 + Math.random() * 0.45,
  });

  function size() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = innerWidth; h = innerHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.round(Math.min(70, w / 18) * density);
    flakes = flakes.slice(0, count);
    while (flakes.length < count) flakes.push(make());
  }

  function frame(t) {
    const dt = Math.min(0.05, (t - (last || t)) / 1000);
    last = t;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = 'rgb(31 77 58 / .16)';
    ctx.lineWidth = 1;
    for (const f of flakes) {
      f.y += f.vy * dt;
      f.sway += dt * 0.8;
      const x = f.x + Math.sin(f.sway) * 12;
      if (f.y - f.r > h) Object.assign(f, make(-4));
      ctx.globalAlpha = f.a;
      ctx.beginPath();
      ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    raf = requestAnimationFrame(frame);
  }

  const play = () => { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } };
  const pause = () => { cancelAnimationFrame(raf); raf = 0; };
  const onVis = () => (document.hidden ? pause() : play());
  let pending = 0;
  const onResize = () => { cancelAnimationFrame(pending); pending = requestAnimationFrame(size); };

  size();
  play();
  document.addEventListener('visibilitychange', onVis);
  addEventListener('resize', onResize);
  return () => {
    pause();
    document.removeEventListener('visibilitychange', onVis);
    removeEventListener('resize', onResize);
    canvas.remove();
  };
}
