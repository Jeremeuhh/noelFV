// Lance les tests SQL de supabase/tests contre le projet lié (npx supabase link) et les résume.
// Chaque fichier tourne dans une transaction annulée : aucune donnée ne reste en base.
// Usage : npm run test:db   (ajoute --verbose pour voir chaque test)
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const verbose = process.argv.includes('--verbose');
const dir = 'supabase/tests';
let failures = 0;

for (const file of readdirSync(dir).filter((f) => f.endsWith('.test.sql')).sort()) {
  let out;
  try {
    out = execFileSync('npx', ['--yes', 'supabase', 'db', 'query', '--remote', '--yes', '-f', `${dir}/${file}`],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' });
  } catch (e) {
    out = `${e.stdout ?? ''}`;
  }
  const json = JSON.parse(out.slice(out.indexOf('{')));
  if (json.error) {
    failures++;
    console.log(`✗ ${file} : ${json.error.message}`);
    continue;
  }
  const rows = json.rows ?? [];
  const bad = rows.filter((r) => r.resultat !== 'ok');
  failures += bad.length;
  console.log(`${bad.length ? '✗' : '✓'} ${file} : ${rows.length - bad.length}/${rows.length} ok`);
  for (const r of verbose ? rows : bad) console.log(`  ${r.n}\t${r.resultat}\t${r.test}`);
}
process.exit(failures ? 1 : 0);
