// Pose le secret partagé du mail « nouvelle surprise » : NOTIFY_ADVENT_SECRET de .env.local (créé s'il
// manque) devient le secret de l'Edge Function notify-advent, et Vault reçoit ce même secret avec l'URL
// de la fonction (notify_advent_secret, notify_advent_url), que lit la tâche pg_cron. Rien de secret
// n'est affiché ni écrit dans le dépôt. À relancer pour changer de secret : effacer la ligne de
// .env.local, puis `node scripts/notify-advent-setup.mjs`.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.loadEnvFile('.env.local');
let secret = process.env.NOTIFY_ADVENT_SECRET;
if (!secret) {
  secret = randomBytes(32).toString('hex');
  appendFileSync('.env.local', `\n# Secret partagé pg_cron -> Edge Function notify-advent (aussi dans Vault)\nNOTIFY_ADVENT_SECRET=${secret}\n`);
  console.log('Nouveau secret ajouté à .env.local.');
}
if (!/^[0-9a-f]{64}$/.test(secret)) throw new Error('NOTIFY_ADVENT_SECRET : 64 caractères hexadécimaux attendus.');
const url = `${process.env.VITE_SUPABASE_URL.replace(/\/$/, '')}/functions/v1/notify-advent`;
if (!/^https:\/\/[a-z0-9]+\.supabase\.co\/functions\/v1\/notify-advent$/.test(url)) throw new Error('VITE_SUPABASE_URL inattendue.');

const dir = mkdtempSync(join(tmpdir(), 'notify-advent-'));
function run(args) {
  try {
    return execFileSync('npx', ['--yes', 'supabase', ...args],
      { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', shell: process.platform === 'win32' });
  } catch (e) {
    // Une erreur peut citer la requête : le secret est masqué.
    throw new Error(`supabase ${args[0]} : ${String(e.stderr || e.stdout || e.message).replaceAll(secret, '***').slice(0, 600)}`);
  }
}
try {
  // 1. Secret de la fonction (fichier temporaire : le secret n'apparaît pas dans la ligne de commande).
  writeFileSync(join(dir, 'secrets.env'), `NOTIFY_ADVENT_SECRET=${secret}\n`);
  run(['secrets', 'set', '--yes', '--env-file', join(dir, 'secrets.env')]);
  // 2. Vault (création ou mise à jour).
  const upsert = (name, value, about) => `
  if exists (select 1 from vault.secrets where name = '${name}') then
    perform vault.update_secret((select id from vault.secrets where name = '${name}'), '${value}');
  else
    perform vault.create_secret('${value}', '${name}', '${about}');
  end if;`;
  writeFileSync(join(dir, 'vault.sql'), `do $$ begin${upsert('notify_advent_secret', secret, 'notify-advent : secret partagé avec la fonction')}${upsert('notify_advent_url', url, 'notify-advent : URL de la fonction')}
end $$;
select count(*)::int as n from vault.secrets where name in ('notify_advent_secret', 'notify_advent_url');`);
  const out = run(['db', 'query', '--remote', '--yes', '-f', join(dir, 'vault.sql')]);
  const n = JSON.parse(out.slice(out.indexOf('{'))).rows?.[0]?.n;
  if (n !== 2) throw new Error('Vault : secrets absents après écriture.');
  console.log('Secret posé : fonction notify-advent et Vault (notify_advent_secret, notify_advent_url).');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
