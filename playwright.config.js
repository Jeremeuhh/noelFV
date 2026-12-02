import { defineConfig } from '@playwright/test';

// Les e2e tournent contre le build (vite preview, port 4174 pour ne gêner ni le dev ni l'ancien site) et le vrai projet Supabase : chaque spec crée
// ses comptes et son événement de test (clé secrète de .env.local, en local seulement) puis les supprime.
// E2E_BASE_URL=https://jeremeuhh.github.io/noelFV/ : mêmes parcours contre le site publié, sans serveur local.
const remote = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: 'e2e',
  outputDir: process.env.AIBOX_SCRATCH_DIR ? `${process.env.AIBOX_SCRATCH_DIR}/test-results` : 'test-results',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  use: { baseURL: remote || 'http://localhost:4174/noelFV/', browserName: 'chromium', headless: true },
  projects: [
    { name: 'mobile-375', use: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } },
    { name: 'desktop-1280', use: { viewport: { width: 1280, height: 900 } } },
  ],
  webServer: remote ? undefined : { command: 'npm run build && npx vite preview --port 4174 --strictPort', url: 'http://localhost:4174/noelFV/', reuseExistingServer: true, timeout: 120_000 },
});
