// Simulation du publipostage : le script Apps Script tourne avec un faux Gmail, aucun mail ne part.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { appsScript, mailHtml, mailText } from '../src/mail.js';

const CFG = {
  title: 'Le Noël canadien des Testeurs', group: 'Testeurs', quand: 'dimanche 20 décembre 2026 à 19:00',
  place: 'Chez Emma', budget: '20 €', msg: '', appUrl: 'https://exemple.test/noel/', expediteur: 'Père Noël', effacerLiens: true,
};
const PEOPLE = [
  ['Alice', 'alice@example.test', 'https://youtu.be/dQw4w9WgXcQ', 'https://exemple.test/noel/#c=AAA.kA'],
  ['Bruno', 'bruno@example.test', 'https://drive.google.com/file/d/1abcdefghijklmnopqrstuvwxyz/view', 'https://exemple.test/noel/#c=BBB.kB'],
  ['Chloé', 'chloe@example.test', '', 'https://exemple.test/noel/#c=CCC.kC'],
  ['David', 'david@example.test', 'https://vimeo.com/123', 'https://exemple.test/noel/#c=DDD.kD'],
];

function sandbox(head = ['prenom', 'email', 'video', 'lien', 'envoye']) {
  const values = [head, ...PEOPLE.map((r) => [...r, ''])];
  const sent = [];
  const sheet = {
    getDataRange: () => ({ getValues: () => values.map((r) => [...r]) }),
    getRange: (r, c) => ({ setValue: (v) => { values[r - 1][c - 1] = v; } }),
  };
  const ctx = vm.createContext({
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheets: () => [sheet] }) },
    GmailApp: { sendEmail: (to, subject, body, opts) => sent.push({ to, subject, body, html: opts.htmlBody, name: opts.name }) },
    Session: { getActiveUser: () => ({ getEmail: () => 'orga@example.test' }) },
    Logger: { log() {} },
  });
  vm.runInContext(appsScript(CFG), ctx);
  return { run: (fn) => vm.runInContext(`${fn}()`, ctx), sent, values };
}

test('envoi test : un seul mail, vers l’organisateur, avec un participant fictif', () => {
  const s = sandbox();
  s.run('envoyerTest');
  assert.equal(s.sent.length, 1);
  assert.equal(s.sent[0].to, 'orga@example.test');
  assert.match(s.sent[0].subject, /^\[TEST\] /);
  assert.match(s.sent[0].html, /Salut Rudolph/);
  assert.match(s.sent[0].html, /#demo/);
  assert.doesNotMatch(s.sent[0].html + s.sent[0].body, /#c=/, 'aucun vrai lien dans le mail d’essai');
});

test('envoi réel simulé : chacun reçoit son lien et seulement le sien, une seule fois', () => {
  const s = sandbox();
  s.run('envoyerTout');
  assert.equal(s.sent.length, 4);
  for (const [prenom, email, , lien] of PEOPLE) {
    const m = s.sent.find((x) => x.to === email);
    assert.ok(m.html.includes(`Salut ${prenom}`) && m.html.includes(lien) && m.body.includes(lien));
    for (const [, , , other] of PEOPLE) if (other !== lien) assert.ok(!m.html.includes(other) && !m.body.includes(other));
  }
  assert.ok(s.values.slice(1).every((r) => typeof r[4] === 'object' && r[4] !== null && r[3] === '(envoyé, lien effacé)'), 'envoi noté, liens effacés');
  s.run('envoyerTout');
  assert.equal(s.sent.length, 4, 'relancer n’envoie rien de plus');
});

test('vidéos : vignette YouTube, vignette par défaut sinon, rien sans vidéo', () => {
  const s = sandbox();
  s.run('envoyerTout');
  const html = (e) => s.sent.find((x) => x.to === e).html;
  assert.match(html('alice@example.test'), /i\.ytimg\.com\/vi\/dQw4w9WgXcQ\/hqdefault\.jpg/);
  assert.match(html('bruno@example.test'), /https:\/\/exemple\.test\/noel\/assets\/video\.jpg/);
  assert.doesNotMatch(html('chloe@example.test'), /Regarder la vidéo/);
});

test('colonne manquante : message clair, aucun envoi', () => {
  const s = sandbox(['prenom', 'email', 'video', 'url', 'envoye']);
  assert.throws(() => s.run('envoyerTout'), /Colonne « lien » introuvable/);
  assert.equal(s.sent.length, 0);
});

test('le mail échappe le HTML et refuse les liens vidéo non https', () => {
  const p = { prenom: '<img src=x onerror=alert(1)>', video: 'javascript:alert(1)', lien: 'https://exemple.test/#c=X' };
  const html = mailHtml(p, CFG);
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('javascript:'));
  assert.match(mailText(p, CFG), /#c=X/);
});
