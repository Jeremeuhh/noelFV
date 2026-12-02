// Sons de l'ouverture, synthétisés en Web Audio : aucun fichier audio, rien sous droits.
// Le contexte audio ne démarre qu'après un geste de l'utilisateur (unlock).

const KEY = 'nc-booster-muted';
const VOLUME = 0.7;

export function createSound() {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null;
  let out = null;
  let noise = null;
  let muted = false;
  try {
    muted = localStorage.getItem(KEY) === '1';
  } catch {
    /* stockage indisponible : son actif */
  }

  // Un son peut être programmé tant que le contexte existe : s'il est encore suspendu
  // (premier glissé au doigt), il partira au relâchement, quand le geste le déverrouille.
  const live = () => ctx && !muted;
  const running = () => live() && ctx.state === 'running';

  function unlock() {
    if (!AC || muted) return;
    if (!ctx) {
      ctx = new AC();
      out = ctx.createGain();
      out.gain.value = VOLUME;
      out.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    // iOS passe le contexte en « interrupted » après un appel ou un changement d'app.
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  }

  // Bruit filtré : froissement, déchirure, carte qui se retourne.
  function hiss(dur, { freq, to = freq, q = 1, gain, type = 'bandpass' }) {
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freq, t);
    if (to !== freq) filter.frequency.exponentialRampToValueAtTime(to, t + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.012, dur / 4));
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(env).connect(out);
    src.start(t, Math.random() * 0.7, dur + 0.05);
  }

  // Cloche : fondamentale et deux partiels inharmoniques qui s'éteignent plus vite.
  function bell(at, freq, gain) {
    const t = ctx.currentTime + at;
    for (const [mult, level, dur] of [[1, gain, 1.6], [2.76, gain * 0.28, 0.6], [5.4, gain * 0.1, 0.25]]) {
      const osc = ctx.createOscillator();
      osc.frequency.value = freq * mult;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(level, t + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(env).connect(out);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }
  }

  function thump() {
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(55, t + 0.2);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(0.45, t + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    osc.connect(env).connect(out);
    osc.start(t);
    osc.stop(t + 0.25);
  }

  return {
    unlock,
    get muted() {
      return muted;
    },
    setMuted(value) {
      muted = value;
      try {
        localStorage.setItem(KEY, value ? '1' : '0');
      } catch {
        /* préférence non mémorisée */
      }
      if (ctx) out.gain.setTargetAtTime(value ? 0 : VOLUME, ctx.currentTime, 0.02);
      if (!value) unlock();
    },
    /** level de 0 à 1 : vitesse du doigt. */
    tear(level) {
      if (running()) hiss(0.045 + Math.random() * 0.04, { freq: 1800 + Math.random() * 2600, q: 1.2, gain: 0.05 + level * 0.3 });
    },
    rip() {
      if (!live()) return;
      hiss(0.42, { freq: 5200, to: 650, q: 0.8, gain: 0.55 });
      thump();
    },
    flip() {
      if (live()) hiss(0.1, { freq: 2400, to: 5200, type: 'highpass', q: 0.7, gain: 0.16 });
    },
    chime() {
      if (!live()) return;
      [784, 988, 1175, 1568].forEach((f, i) => bell(i * 0.09, f, 0.12));
      bell(0.42, 2093, 0.05);
    },
    destroy() {
      ctx?.close().catch(() => {});
      ctx = null;
    },
  };
}
