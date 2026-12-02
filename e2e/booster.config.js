// Tests du module booster, servis par Vite (imports gsap et canvas-confetti).
// Lancement : npx playwright test -c e2e/booster.config.js
import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const scratch = process.env.AIBOX_SCRATCH_DIR;
const PORT = 5174;

export default defineConfig({
  testDir: '.',
  testMatch: 'booster.e2e.js',
  outputDir: scratch ? `${scratch}/booster-results` : '../test-results/booster',
  globalSetup: './booster.setup.js',
  timeout: 60_000,
  use: { baseURL: `http://127.0.0.1:${PORT}/noelFV/`, browserName: 'chromium', headless: true },
  projects: [
    { name: 'mobile-375', use: { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } },
    { name: 'desktop-1280', use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    // --bypass-lock : un serveur de dev peut déjà tourner sur 5173 pendant les tests.
    command: `npx vite --host 127.0.0.1 --port ${PORT} --strictPort --bypass-lock`,
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    url: `http://127.0.0.1:${PORT}/noelFV/booster-demo.html`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
