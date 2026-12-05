// Tailles des médias : limite du bucket et affichage lisible (sans DOM).

export const MAX_VIDEO = 52_428_800; // 50 Mo, la limite du bucket videos

export const megabytes = (n) => (n < 1_048_576
  ? `${Math.max(1, Math.round(n / 1024))} Ko`
  : `${(n / 1_048_576).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`);
