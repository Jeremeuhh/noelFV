// Chiffrement « scellé » : chaque participant a une paire de clés ECDH P-256 créée dans son navigateur.
// L'organisateur ne reçoit que les clés publiques : il peut chiffrer pour chacun, jamais déchiffrer.
const { subtle } = globalThis.crypto;
const te = new TextEncoder();
const td = new TextDecoder();
const EC = { name: 'ECDH', namedCurve: 'P-256' };

export const b64u = {
  enc: (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
};

// Objet <-> texte compatible URL. Toute donnée lue depuis un lien est non fiable : à valider par l'appelant.
export const pack = (obj) => b64u.enc(te.encode(JSON.stringify(obj)));
export const unpack = (s) => JSON.parse(td.decode(b64u.dec(s)));

export const randomId = () => b64u.enc(crypto.getRandomValues(new Uint8Array(9)));

export async function newKeyPair() {
  const kp = await subtle.generateKey(EC, true, ['deriveKey', 'deriveBits']);
  return {
    pub: b64u.enc(new Uint8Array(await subtle.exportKey('raw', kp.publicKey))),
    priv: await subtle.exportKey('jwk', kp.privateKey),
  };
}

// ECDH -> HKDF -> AES-GCM. `info` lie le chiffré à son événement, son tirage et son destinataire.
async function aesKey(privateKey, pubB64, info) {
  const pub = await subtle.importKey('raw', b64u.dec(pubB64), EC, false, []);
  const bits = await subtle.deriveBits({ name: 'ECDH', public: pub }, privateKey, 256);
  const hk = await subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: te.encode(info) },
    hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

/**
 * Chiffre un message pour chaque destinataire avec une clé éphémère jetée ensuite.
 * Tous les messages sont remplis à la même longueur : la taille ne trahit pas le prénom tiré.
 * @param {Array<{pub: string, info: string, data: object}>} items
 * @returns {Promise<{eph: string, cts: string[]}>}
 */
// Remplit tous les messages à la même longueur (espaces : JSON.parse les ignore).
function padAll(objs) {
  const bytes = objs.map((o) => te.encode(JSON.stringify(o)));
  const len = Math.ceil(Math.max(...bytes.map((b) => b.length)) / 64) * 64;
  return bytes.map((b) => { const p = new Uint8Array(len).fill(0x20); p.set(b); return p; });
}

async function gcm(key, plain) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return b64u.enc(out);
}

export async function seal(items) {
  const eph = await subtle.generateKey(EC, true, ['deriveBits']);
  const padded = padAll(items.map((it) => it.data));
  const cts = await Promise.all(items.map(async (it, i) => gcm(await aesKey(eph.privateKey, it.pub, it.info), padded[i])));
  return { eph: b64u.enc(new Uint8Array(await subtle.exportKey('raw', eph.publicKey))), cts };
}

/** Déchiffre un message scellé ; lève une erreur si la clé ou le contexte ne correspondent pas. */
export async function open(privJwk, ephPub, ct, info) {
  const priv = await subtle.importKey('jwk', privJwk, EC, false, ['deriveBits']);
  const key = await aesKey(priv, ephPub, info);
  const bytes = b64u.dec(ct);
  const plain = await subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
  return JSON.parse(td.decode(plain));
}

/**
 * Mode mail : un lien par personne, chiffré avec sa propre clé AES-GCM, rangée à côté dans le fragment #.
 * Qui a le lien lit le message ; sans le lien entier, rien. Tous les jetons ont la même longueur.
 * @returns {Promise<string[]>} jetons « chiffré.clé »
 */
export async function lockLinks(datas) {
  return Promise.all(padAll(datas).map(async (plain) => {
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const key = await subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
    return `${await gcm(key, plain)}.${b64u.enc(raw)}`;
  }));
}

export async function unlockLink(token) {
  const [ct, k] = String(token).split('.');
  const key = await subtle.importKey('raw', b64u.dec(k), 'AES-GCM', false, ['decrypt']);
  const bytes = b64u.dec(ct);
  return JSON.parse(td.decode(await subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12))));
}
