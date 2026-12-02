// Inclinaison du paquet (souris, doigt pendant la déchirure, ou gyroscope) et reflets holographiques.
// À chaque image, seuls des transform changent : rien ne force de mise en page.

const MAX_DEG = 13;
const clamp = (v) => Math.min(1, Math.max(-1, v));

/** iOS 13+ : l'accès au gyroscope se demande pendant un geste de l'utilisateur. */
export const gyroNeedsPermission = () => typeof window.DeviceOrientationEvent?.requestPermission === 'function';

export function createTilt({ stage, pack, tilt, foil, sheen, glare, shadow, onGyro }) {
  const target = { x: 0, y: 0 };
  const cur = { x: 0, y: 0 };
  let raf = 0;
  let enabled = true;
  let gyroOn = false;
  let base = null;

  function render() {
    const { x, y } = cur;
    tilt.style.transform = `rotateX(${(-y * MAX_DEG).toFixed(2)}deg) rotateY(${(x * MAX_DEG).toFixed(2)}deg)`;
    foil.style.transform = `translate3d(${(x * -16).toFixed(2)}%, ${(y * -12).toFixed(2)}%, 0)`;
    sheen.style.transform = `translate3d(${(x * 20).toFixed(2)}%, ${(y * 9).toFixed(2)}%, 0)`;
    glare.style.transform = `translate3d(${(x * 28).toFixed(2)}%, ${(y * 26).toFixed(2)}%, 0)`;
    shadow.style.transform = `translate3d(${(x * 9).toFixed(1)}px, 0, 0) scaleX(${(1 - Math.abs(y) * 0.08).toFixed(3)})`;
  }

  function tick() {
    cur.x += (target.x - cur.x) * 0.14;
    cur.y += (target.y - cur.y) * 0.14;
    render();
    raf = Math.abs(target.x - cur.x) + Math.abs(target.y - cur.y) > 0.002 ? requestAnimationFrame(tick) : 0;
  }

  function aim(x, y) {
    if (!enabled) return;
    target.x = clamp(x);
    target.y = clamp(y);
    if (!raf) raf = requestAnimationFrame(tick);
  }

  function aimAt(clientX, clientY) {
    const r = pack.getBoundingClientRect();
    aim((clientX - r.left - r.width / 2) / (r.width * 0.9), (clientY - r.top - r.height / 2) / (r.height * 0.7));
  }

  const onMove = (e) => {
    if (e.pointerType !== 'touch') aimAt(e.clientX, e.clientY);
  };
  const onLeave = (e) => {
    if (e.pointerType !== 'touch' && !gyroOn) aim(0, 0);
  };

  function onOrient(e) {
    if (e.beta == null || e.gamma == null) return;
    if (!gyroOn) {
      gyroOn = true;
      onGyro?.();
    }
    let { beta, gamma } = e;
    const angle = screen.orientation?.angle ?? window.orientation ?? 0;
    if (angle === 90) [beta, gamma] = [-gamma, beta];
    else if (angle === 270 || angle === -90) [beta, gamma] = [gamma, -beta];
    // Le neutre suit lentement la position du téléphone : seuls les mouvements comptent.
    base = base == null ? beta : base + (beta - base) * 0.015;
    aim(gamma / 25, (beta - base) / 18);
  }

  // On écoute tout de suite : sans autorisation (iOS), aucun événement n'arrive.
  window.addEventListener('deviceorientation', onOrient);
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerleave', onLeave);

  return {
    aim,
    aimAt,
    get gyroActive() {
      return gyroOn;
    },
    /** À appeler directement dans un gestionnaire de clic. Renvoie true si le gyroscope est autorisé. */
    async requestGyro() {
      try {
        return (await window.DeviceOrientationEvent.requestPermission()) === 'granted';
      } catch {
        return false;
      }
    },
    /** Désactivé : le paquet revient doucement à plat et ne suit plus rien. */
    setEnabled(value, { instant = false } = {}) {
      if (!value) {
        target.x = 0;
        target.y = 0;
        if (instant) {
          cancelAnimationFrame(raf);
          raf = 0;
          cur.x = 0;
          cur.y = 0;
          render();
        } else if (!raf) raf = requestAnimationFrame(tick);
      }
      enabled = value;
    },
    destroy() {
      cancelAnimationFrame(raf);
      stage.removeEventListener('pointermove', onMove);
      stage.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('deviceorientation', onOrient);
    },
  };
}
