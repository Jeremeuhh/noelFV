// Tests de l'ouverture 3D, contre le build (CSP de production) de gift3d-demo.html.
//   npm run test:gift3d                       tests
//   GIFT3D_CAPTURES=<dossier> npm run test:gift3d   captures et vidéo (gift3d.captures.js)
// WebGL tourne en logiciel (SwiftShader) : la démo est ouverte avec ?software.
import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const scratch = process.env.AIBOX_SCRATCH_DIR;
const PORT = 4175;
const captures = Boolean(process.env.GIFT3D_CAPTURES);

export default defineConfig({
  testDir: '.',
  testMatch: captures ? 'gift3d.captures.js' : 'gift3d.e2e.js',
  outputDir: scratch ? `${scratch}/gift3d-results` : '../test-results/gift3d',
  timeout: captures ? 240_000 : 60_000,
  workers: 1,
  use: {
    baseURL: `http://localhost:${PORT}/noelFV/`,
    browserName: 'chromium',
    headless: true,
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  projects: [
    // Densité 2 pour les captures seulement : en rendu logiciel, quatre fois plus de pixels ralentissent
    // l'animation bien plus que sur un GPU de téléphone, et fausseraient le budget de 3 s des tests.
    { name: 'mobile-375', use: { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true, deviceScaleFactor: captures ? 2 : 1 } },
    { name: 'desktop-1280', use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    command: 'npx vite build -c e2e/gift3d.vite.config.js && npx vite preview -c e2e/gift3d.vite.config.js',
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    url: `http://localhost:${PORT}/noelFV/gift3d-demo.html`,
    reuseExistingServer: true,
    timeout: 180_000,
  },
});
