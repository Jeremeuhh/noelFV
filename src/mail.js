// Mails personnels du mode « envoi par mail ».
// Les fonctions de ce fichier sont recopiées telles quelles (Function.toString) dans le script
// Google Apps Script : l'aperçu de l'appli et le vrai mail sortent du même code.
// Elles ne doivent donc dépendre de rien d'autre que d'elles-mêmes et de CONFIG.

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Seuls les liens https sont acceptés (pas de javascript: venu d'un lien). YouTube et Drive s'intègrent.
export function videoInfo(url) {
  const u = String(url || '').trim();
  if (!/^https:\/\/[^\s"'<>]+$/i.test(u)) return null;
  const yt = u.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
  if (yt) return { url: u, embed: `https://www.youtube-nocookie.com/embed/${yt[1]}`, thumb: `https://i.ytimg.com/vi/${yt[1]}/hqdefault.jpg` };
  const dr = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]{20,})/);
  if (dr) return { url: u, embed: `https://drive.google.com/file/d/${dr[1]}/preview`, thumb: '' };
  return { url: u, embed: '', thumb: '' };
}

export function mailSubject(cfg) {
  return `🎁 ${cfg.title} : ton cadeau t’attend`;
}

/** Mail HTML : tableaux et styles en ligne (Gmail, Apple Mail, Outlook). p = { prenom, video, lien } */
export function mailHtml(p, cfg) {
  const v = videoInfo(p.video);
  const thumb = (v && v.thumb) || `${cfg.appUrl}assets/video.jpg`;
  const infos = [['Quand', cfg.quand], ['Où', cfg.place], ['Budget', cfg.budget]].filter((r) => r[1]);
  const serif = "font-family:Georgia,'Times New Roman',serif;";
  const sans = "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(cfg.title)}</title></head>
<body style="margin:0;padding:0;background:#f8f3ea;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f8f3ea;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#fffdf8;border:1px solid #e4dccd;">
<tr><td style="background:#1f4d3a;border-bottom:4px solid #a3262a;padding:28px 32px;">
<p style="margin:0 0 6px;${sans}font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#e9c46a;font-weight:bold;">Les ${esc(cfg.group)}</p>
<h1 style="margin:0;${serif}font-size:28px;line-height:1.2;color:#ffffff;">${esc(cfg.title)}</h1>
</td></tr>
<tr><td style="padding:28px 32px 4px;${sans}font-size:16px;line-height:1.6;color:#1d2a24;">
<p style="margin:0 0 12px;">Salut ${esc(p.prenom)},</p>
<p style="margin:0;">Le tirage est fait ! ${v ? 'Regarde d’abord la petite vidéo, puis ouvre' : 'Ouvre'} ton cadeau pour découvrir à qui tu vas offrir quelque chose.</p>
${cfg.msg ? `<p style="margin:12px 0 0;font-style:italic;color:#55625b;">${esc(cfg.msg)}</p>` : ''}
</td></tr>
${v ? `<tr><td style="padding:20px 32px 0;">
<a href="${esc(v.url)}" style="text-decoration:none;"><img src="${esc(thumb)}" width="536" alt="Regarder la vidéo" style="display:block;width:100%;max-width:536px;height:auto;border:0;border-radius:8px;"></a>
<p style="margin:10px 0 0;${sans}font-size:15px;"><a href="${esc(v.url)}" style="color:#1f4d3a;font-weight:bold;">&#9654;&nbsp;Regarder la vidéo</a></p>
</td></tr>` : ''}
<tr><td align="center" style="padding:28px 32px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#a3262a" style="border-radius:28px;">
<a href="${esc(p.lien)}" style="display:inline-block;padding:16px 36px;${sans}font-size:18px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:28px;">&#127873;&nbsp;Ouvre ton cadeau</a>
</td></tr></table>
</td></tr>
${infos.length ? `<tr><td style="padding:0 32px 24px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px dashed #e4dccd;${sans}font-size:15px;color:#1d2a24;">
${infos.map((r) => `<tr><td style="padding:10px 12px 0 0;color:#55625b;width:80px;vertical-align:top;">${r[0]}</td><td style="padding:10px 0 0;font-weight:bold;">${esc(r[1])}</td></tr>`).join('\n')}
</table></td></tr>` : ''}
<tr><td style="padding:16px 32px 28px;${sans}font-size:13px;line-height:1.5;color:#55625b;border-top:1px solid #e4dccd;">
Ce mail est pour toi seul·e : le bouton montre ton tirage à toute personne qui clique dessus. Ne le transfère pas.
</td></tr>
</table></td></tr></table>
</body></html>`;
}

/** Version texte : corps des mails (repli) et lien mailto. */
export function mailText(p, cfg) {
  const v = videoInfo(p.video);
  const infos = [['Quand', cfg.quand], ['Où', cfg.place], ['Budget', cfg.budget]].filter((r) => r[1]);
  return [
    `Salut ${p.prenom},`, '',
    `Le tirage de « ${cfg.title} » est fait !`,
    cfg.msg || null,
    v ? `\nLa vidéo : ${v.url}` : null,
    `\nOuvre ton cadeau pour découvrir à qui tu offres : ${p.lien}`,
    infos.length ? `\n${infos.map((r) => `${r[0]} : ${r[1]}`).join('\n')}` : null,
    '\nCe lien est pour toi seul·e : il montre ton tirage à toute personne qui l’ouvre.',
  ].filter((x) => x !== null).join('\n');
}

// ---------- Fonctions qui ne tournent que dans Google Apps Script ----------

function lignes_() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  const values = sheet.getDataRange().getValues();
  const head = values[0].map((x) => String(x).trim().toLowerCase());
  const col = (name) => head.indexOf(name);
  ['prenom', 'email', 'video', 'lien', 'envoye'].forEach((c) => {
    if (col(c) < 0) throw new Error(`Colonne « ${c} » introuvable en ligne 1. Recolle les lignes copiées depuis l’appli, en A1.`);
  });
  const rows = values.slice(1).map((r, i) => ({
    ligne: i + 2, prenom: String(r[col('prenom')]).trim(), email: String(r[col('email')]).trim(),
    video: String(r[col('video')]).trim(), lien: String(r[col('lien')]).trim(), envoye: r[col('envoye')],
  })).filter((p) => p.email);
  return { sheet, col, rows };
}

function envoyer_(p, prefixe) {
  GmailApp.sendEmail(p.email, prefixe + mailSubject(CONFIG), mailText(p, CONFIG), { htmlBody: mailHtml(p, CONFIG), name: CONFIG.expediteur });
}

/** Mail d'essai vers ta propre adresse, avec un participant fictif : aucun vrai tirage n'y figure. */
function envoyerTest() {
  const { rows } = lignes_();
  const moi = Session.getActiveUser().getEmail();
  envoyer_({ prenom: 'Rudolph', email: moi, video: rows.length ? rows[0].video : '', lien: `${CONFIG.appUrl}#demo` }, '[TEST] ');
  Logger.log(`Mail d’essai envoyé à ${moi}.`);
}

/** Un mail à chaque participant. Relancer n'envoie pas deux fois : la colonne « envoye » fait foi. */
function envoyerTout() {
  const { sheet, col, rows } = lignes_();
  let n = 0;
  for (const p of rows) {
    if (p.envoye) continue;
    if (!/^https?:\/\/\S+#c=\S+$/.test(p.lien)) throw new Error(`Ligne ${p.ligne} (${p.prenom}) : lien personnel manquant ou abîmé.`);
    envoyer_(p, '');
    sheet.getRange(p.ligne, col('envoye') + 1).setValue(new Date());
    if (CONFIG.effacerLiens) sheet.getRange(p.ligne, col('lien') + 1).setValue('(envoyé, lien effacé)');
    n++;
  }
  Logger.log(`${n} mail(s) envoyé(s).`);
}

/** Texte complet du script à coller dans Extensions › Apps Script. */
export function appsScript(cfg) {
  return `/**
 * Publipostage « ${cfg.title} », généré par l'appli Noël canadien.
 *
 * 1. Colle en A1 de la première feuille les lignes copiées depuis l'appli.
 * 2. Choisis envoyerTest puis Exécuter : un mail d'essai part vers ton adresse, avec un participant fictif.
 * 3. Choisis envoyerTout puis Exécuter : chaque participant reçoit son mail. Relancer n'envoie pas deux fois.
 *
 * Après l'envoi, les liens sont effacés du Sheet (effacerLiens). Ils restent dans tes « Envoyés » :
 * n'y clique pas, c'est là que repose la confiance.
 */
const CONFIG = ${JSON.stringify(cfg, null, 2)};

${[esc, videoInfo, mailSubject, mailHtml, mailText, lignes_, envoyer_, envoyerTest, envoyerTout].map(String).join('\n\n')}
`;
}
