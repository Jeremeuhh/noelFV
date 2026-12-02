import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  outputDir: process.env.AIBOX_SCRATCH_DIR ? `${process.env.AIBOX_SCRATCH_DIR}/test-results` : 'test-results',
  timeout: 90_000,
  use: { baseURL: 'http://127.0.0.1:4173/', browserName: 'chromium' },
  projects: [
    { name: 'mobile-375', use: { viewport: { width: 375, height: 812 } } },
    { name: 'desktop-1280', use: { viewport: { width: 1280, height: 900 } } },
  ],
  webServer: { command: 'npm start', url: 'http://127.0.0.1:4173/', reuseExistingServer: true },
});
