// Ouverture 3D d'une case du calendrier : un vrai paquet (modèle et clips Blender, rendu Three.js).
//
//   const { playGift3D } = await import('../gift3d/gift3d.js');
//   await playGift3D(stage, { variant: 'ecossais', label: '12 déc.', onOpened, signal });
//
// stage    conteneur positionné (surimpression plein écran) ; le module y pose sa propre couche.
// variant  une valeur de GIFT_VARIANTS (src/decor/gifts.js) ; inconnue : 'classique'.
// label    texte de l'étiquette (court : « 12 déc. »).
// onOpened appelé une fois, quand le couvercle saute (le geste est alors acquis).
// signal   AbortSignal : annule, libère tout et rejette avec signal.reason.
//
// Résout quand l'ouverture est finie : la couche 3D est déjà retirée du stage et tout ce qu'elle
// a créé (contexte WebGL, textures, écouteurs, son) est libéré ; l'appelant révèle ses médias.
// Rejette (Gift3DUnavailable) sans rien charger de lourd si WebGL 2 manque, s'il n'est
// qu'émulé en logiciel, ou si prefers-reduced-motion est actif ; rejette aussi si le chargement
// échoue. Dans tous ces cas l'appelant garde son ouverture 2D. Une panne après le saut du
// couvercle (onOpened déjà appelé) résout au lieu de rejeter : pas de seconde ouverture en 2D.
//
// Ce fichier reste minuscule : Three.js et le modèle ne se chargent qu'après ces vérifications.

export class Gift3DUnavailable extends Error {
  /** reason : 'reduced-motion' | 'webgl' | 'load' | 'stage' | 'runtime' */
  constructor(reason, message, options) {
    super(message, options);
    this.name = 'Gift3DUnavailable';
    this.reason = reason;
  }
}

/** Rejetée à l'annulation (jamais réglée sans signal) : n'attend pas un chargement abandonné. */
function whenAborted(signal) {
  const aborted = new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason), { once: true }));
  aborted.catch(() => {});
  return aborted;
}

// Rendu logiciel : Chrome ne le signale pas toujours via failIfMajorPerformanceCaveat (SwiftShader
// passe), d'où le nom du renderer en plus. Trop lent pour l'ouverture : la 2D prend le relais.
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;

function hasWebGL2(allowSoftware) {
  try {
    const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: !allowSoftware });
    if (!gl) return false;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return allowSoftware || !SOFTWARE.test(renderer);
  } catch {
    return false;
  }
}

/** Vrai si l'ouverture 3D peut se jouer ici (même test que playGift3D, sans rien charger). */
export function canPlayGift3D({ allowSoftware = false } = {}) {
  return !matchMedia('(prefers-reduced-motion: reduce)').matches && hasWebGL2(allowSoftware);
}

/**
 * Options internes, hors contrat : allowSoftware (accepte un WebGL émulé, pour la démo et les
 * tests headless) et timeScale (ralenti des captures).
 */
export async function playGift3D(stage, options = {}) {
  const { signal, allowSoftware = false } = options;
  signal?.throwIfAborted();
  if (!(stage instanceof HTMLElement)) throw new Gift3DUnavailable('stage', 'playGift3D : stage doit être un élément.');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    throw new Gift3DUnavailable('reduced-motion', 'Mouvement réduit demandé : ouverture 2D.');
  }
  if (!hasWebGL2(allowSoftware)) throw new Gift3DUnavailable('webgl', 'WebGL 2 indisponible : ouverture 2D.');

  let scene;
  try {
    scene = await Promise.race([import('./scene.js'), whenAborted(signal)]);
  } catch (err) {
    if (signal?.aborted) throw signal.reason;
    throw new Gift3DUnavailable('load', 'Module 3D introuvable.', { cause: err });
  }
  signal?.throwIfAborted();
  return scene.play(stage, options);
}
