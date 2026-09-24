import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  // Performance runs are opt-in: PERF=1 npx playwright test --grep @perf --headed
  grepInvert: process.env.PERF ? undefined : /@perf/,
  use: { baseURL: 'http://localhost:5190' },
  webServer: { command: 'npm run preview', url: 'http://localhost:5190', reuseExistingServer: !process.env.CI, timeout: 60_000 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
