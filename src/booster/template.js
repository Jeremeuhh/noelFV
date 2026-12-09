// Gabarit HTML du module. Aucune donnée de l'utilisateur ici : les textes sont posés ensuite
// avec textContent. Pas d'attribut style (CSP style-src 'self').

const BOW = `
  <path d="M60 40C45 13 15 6 12 25c-2 16 26 21 48 15z" fill="#d9b04a" stroke="#7d5b12" stroke-width="2"/>
  <path d="M60 40c15-27 45-34 48-15 2 16-26 21-48 15z" fill="#d9b04a" stroke="#7d5b12" stroke-width="2"/>
  <path d="M57 26c-9-10-27-15-35-9M63 26c9-10 27-15 35-9" fill="none" stroke="#f6e3a6" stroke-width="3" stroke-linecap="round" opacity=".8"/>
  <path d="M55 44L39 76l10-4 5 8 7-34z" fill="#c99a2e" stroke="#7d5b12" stroke-width="2" stroke-linejoin="round"/>
  <path d="M65 44l16 32-10-4-5 8-7-34z" fill="#c99a2e" stroke="#7d5b12" stroke-width="2" stroke-linejoin="round"/>
  <ellipse cx="60" cy="40" rx="10" ry="9" fill="#e9c46a" stroke="#7d5b12" stroke-width="2"/>`;

const SPEAKER = '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/>';

export const template = (id) => `
<div class="nc-booster__stage">
  <div class="nc-booster__tools">
    <button type="button" class="nc-booster__tool nc-booster__gyro" hidden>Activer l’inclinaison</button>
    <button type="button" class="nc-booster__tool nc-booster__mute" aria-pressed="false" title="Couper le son">
      <svg class="nc-i-on" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${SPEAKER}<path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      <svg class="nc-i-off" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${SPEAKER}<path d="M16.5 9.5l5 5m0-5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      <span class="nc-sr">Couper le son</span>
    </button>
  </div>
  <div class="nc-booster__glow" aria-hidden="true"></div>

  <div class="nc-booster__scene">
    <div class="nc-pack" aria-hidden="true">
      <div class="nc-pack__shadow"></div>
      <div class="nc-pack__tilt">
        <div class="nc-pack__body">
          <div class="nc-pack__ribbon nc-pack__ribbon--v"></div>
          <div class="nc-pack__ribbon nc-pack__ribbon--h"></div>
          <div class="nc-pack__foil"><i></i></div>
          <div class="nc-pack__sheen"><i></i></div>
          <svg class="nc-pack__bow" viewBox="0 0 120 82" focusable="false">${BOW}</svg>
          <div class="nc-pack__tag">
            <span class="nc-pack__tag-to">Ton tirage</span>
            <span class="nc-pack__tag-event"></span>
          </div>
          <div class="nc-pack__crimp"></div>
          <div class="nc-pack__glare"><i></i></div>
        </div>
        <div class="nc-pack__gap"></div>
        <div class="nc-pack__lid">
          <div class="nc-pack__strip nc-pack__strip--rest"></div>
          <div class="nc-pack__strip nc-pack__strip--torn"></div>
        </div>
        <div class="nc-pack__tearline"></div>
        <div class="nc-pack__spark"></div>
        <div class="nc-pack__ghost"></div>
      </div>
      <div class="nc-pack__tearzone"></div>
    </div>

    <div class="nc-booster__cards">
      <article class="nc-card nc-card--recipient" aria-labelledby="${id}-name">
        <div class="nc-card__inner">
          <div class="nc-card__back" aria-hidden="true"><svg viewBox="0 0 120 82" focusable="false">${BOW}</svg></div>
          <div class="nc-card__face">
            <h2 class="nc-card__title" id="${id}-name" tabindex="-1">
              <span class="nc-card__lead">Tu offres un cadeau à</span>
              <span class="nc-card__name"></span>
            </h2>
            <div class="nc-card__block">
              <h3 class="nc-card__h3">Ses envies</h3>
              <p class="nc-card__wishes"></p>
            </div>
            <div class="nc-card__block nc-card__event">
              <h3 class="nc-card__h3 nc-card__event-title"></h3>
              <dl class="nc-card__dl"></dl>
              <p class="nc-card__msg"></p>
            </div>
            <div class="nc-card__gloss" aria-hidden="true"><i class="nc-card__shine"></i></div>
          </div>
        </div>
      </article>

      <article class="nc-card nc-card--video" aria-labelledby="${id}-video">
        <div class="nc-card__inner">
          <div class="nc-card__back" aria-hidden="true"><svg viewBox="0 0 120 82" focusable="false">${BOW}</svg></div>
          <div class="nc-card__face">
            <h2 class="nc-card__title nc-card__title--video" id="${id}-video">Ta vidéo</h2>
            <button type="button" class="nc-card__play" aria-haspopup="dialog">
              <span class="nc-card__poster"><img alt="" decoding="async"></span>
              <span class="nc-card__badge" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M8.5 5.5v13l10.5-6.5z" fill="currentColor"/></svg></span>
              <span class="nc-card__play-label">Regarder la vidéo</span>
            </button>
            <p class="nc-card__soon">Ta vidéo arrive bientôt.</p>
            <p class="nc-card__note">Le lecteur permet aussi de la télécharger.</p>
            <div class="nc-card__gloss" aria-hidden="true"><i class="nc-card__shine"></i></div>
          </div>
        </div>
      </article>
    </div>
  </div>

  <div class="nc-booster__controls">
    <p class="nc-booster__hint">
      <span class="nc-booster__hint-mouse">Fais glisser la souris le long des pointillés, ou utilise le bouton.</span>
      <span class="nc-booster__hint-touch">Fais glisser ton doigt le long des pointillés pour déchirer le paquet.</span>
    </p>
    <button type="button" class="nc-btn nc-btn--ghost nc-booster__open">Découvrir à qui j’offre</button>
  </div>
  <div class="nc-booster__after">
    <button type="button" class="nc-btn nc-btn--ghost nc-booster__replay">Rejouer l’ouverture</button>
  </div>
</div>

<p class="nc-sr nc-booster__live" aria-live="polite"></p>

${playerTemplate(id)}`;

// Lecteur seul (dialog), repris par le calendrier de l'Avent : à placer dans un élément .nc-booster.
export const playerTemplate = (id, title = 'Ta vidéo') => `<dialog class="nc-player" aria-labelledby="${id}-player">
  <div class="nc-player__panel">
    <div class="nc-player__head">
      <h2 class="nc-player__title" id="${id}-player">${title}</h2>
      <button type="button" class="nc-btn nc-btn--ghost nc-player__close">Fermer</button>
    </div>
    <div class="nc-player__frame">
      <video class="nc-player__video" controls playsinline webkit-playsinline preload="metadata"></video>
    </div>
    <div class="nc-player__actions">
      <a class="nc-btn nc-player__download" download>Télécharger</a>
      <button type="button" class="nc-btn nc-btn--ghost nc-player__save" hidden>Enregistrer</button>
    </div>
    <p class="nc-player__status" role="status"></p>
  </div>
</dialog>`;
