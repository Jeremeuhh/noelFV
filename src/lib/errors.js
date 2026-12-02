// Traduit les erreurs de Supabase (Auth, PostgREST, Storage) en phrases pour l'utilisateur.
const AUTH = {
  invalid_credentials: 'Email ou mot de passe incorrect.',
  email_not_confirmed: 'Ton adresse n’est pas encore confirmée : clique sur le lien reçu par mail.',
  user_already_exists: 'Un compte existe déjà avec cette adresse : connecte-toi.',
  email_exists: 'Un compte existe déjà avec cette adresse : connecte-toi.',
  weak_password: 'Mot de passe trop faible : 8 caractères minimum.',
  same_password: 'C’est déjà ton mot de passe actuel.',
  email_address_invalid: 'Cette adresse email n’est pas valide.',
  email_address_not_authorized: 'Le serveur d’envoi de test ne peut pas écrire à cette adresse. Préviens l’organisateur.',
  over_email_send_rate_limit: 'Trop de mails envoyés d’un coup : réessaie dans une heure.',
  over_request_rate_limit: 'Trop d’essais : patiente quelques minutes.',
  otp_expired: 'Ce lien a expiré ou a déjà servi.',
  session_not_found: 'Ta session a expiré : reconnecte-toi.',
  refresh_token_not_found: 'Ta session a expiré : reconnecte-toi.',
  signup_disabled: 'Les inscriptions sont fermées.',
};

export function message(error) {
  if (!error) return '';
  if (AUTH[error.code]) return AUTH[error.code];
  if (error.code === '42501') return 'Action réservée à l’organisateur.';
  // Nos fonctions SQL lèvent déjà des messages en français (codes 22023, P0002).
  if (['22023', 'P0002', 'P0001'].includes(error.code) && error.message) return error.message;
  // Erreurs de l'appli déjà rédigées pour l'utilisateur (envoi de vidéo…).
  if (error.code === 'app' && error.message) return error.message;
  if (error.name === 'AuthRetryableFetchError' || /fetch|network/i.test(error.message || '')) {
    return 'Connexion impossible : vérifie ton réseau et réessaie.';
  }
  if (/row-level security|permission denied/i.test(error.message || '')) return 'Action non autorisée.';
  return 'Quelque chose s’est mal passé. Réessaie dans un instant.';
}
