import { defineConfig, devices } from '@playwright/test';

/** Opt-in suites, each run only when its variable is set, e.g. `PERF=1 npx playwright test --grep @perf --headed`. */
const OPT_IN: Record<string, string | undefined> = {
  '@perf': process.env.PERF,
  '@capture': process.env.CAPTURE,
  '@readability': process.env.READABILITY,
};
const skipped = Object.keys(OPT_IN).filter((tag) => !OPT_IN[tag]);

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  grepInvert: skipped.length > 0 ? new RegExp(skipped.join('|')) : undefined,
  use: { baseURL: 'http://localhost:5190' },
  webServer: { command: 'npm run preview', url: 'http://localhost:5190', reuseExistingServer: !process.env.CI, timeout: 60_000 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
