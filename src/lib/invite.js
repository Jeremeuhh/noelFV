// Codes d'invitation : 16 caractères sans ambiguïté (ni I, L, O, 0, 1), en blocs de 4.
// Seule l'empreinte sha256 est stockée en base (admin_set_invite_code).
export const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function newInviteCode(random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  const out = [];
  const limit = 256 - (256 % ALPHABET.length); // rejet : pas de biais modulo
  while (out.length < 16) {
    for (const b of random(32)) {
      if (b < limit && out.length < 16) out.push(ALPHABET[b % ALPHABET.length]);
    }
  }
  return out.join('').match(/.{4}/g).join('-');
}

// Saisie ou lien → forme canonique (majuscules, sans espaces). Le serveur compare l'empreinte exacte.
export const normalizeInvite = (code) => (typeof code === 'string' ? code.replace(/\s+/g, '').toUpperCase().slice(0, 40) : '');

export const inviteLink = (code, base) => `${base}inscription.html#invitation=${encodeURIComponent(code)}`;

// Texte prêt à coller dans un groupe (Snapchat, WhatsApp…) depuis la feuille de partage du téléphone.
export const inviteMessage = (link) => `🎄 Inscris-toi à notre Noël canadien : ${link}`;

export function readInvite(hash) {
  const params = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  return normalizeInvite(params.get('invitation') || '');
}
