// Build de test de l'ouverture 3D : la config du site (même CSP, mêmes chunks) plus la page
// gift3d-demo.html, qui n'est pas publiée. Sortie hors de dist/ pour ne pas gêner le site.
import { resolve } from 'node:path';
import site from '../vite.config.js';

const root = resolve(import.meta.dirname, '..');
const scratch = process.env.AIBOX_SCRATCH_DIR;

export default (env) => {
  const config = site(env);
  config.build.rolldownOptions.input['gift3d-demo'] = resolve(root, 'gift3d-demo.html');
  config.build.outDir = scratch ? resolve(scratch, 'dist-gift3d') : resolve(root, 'test-results/dist-gift3d');
  config.build.emptyOutDir = true;
  config.preview = { port: 4175, strictPort: true };
  return config;
};
