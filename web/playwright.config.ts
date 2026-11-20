import { defineConfig, devices } from '@playwright/test';

/** Opt-in suites, each run only when its variable is set, e.g. `PERF=1 npx playwright test --grep @perf --headed`. */
const OPT_IN: Record<string, string | undefined> = {
  '@perf': process.env.PERF,
  '@capture': process.env.CAPTURE,
  '@readability': process.env.READABILITY,
};
const skipped = Object.keys(OPT_IN).filter((tag) => !OPT_IN[tag]);
/**
 * Suites that load the page heavily (axe walks every text node; the probe plays at 16×). Beside the
 * smoke tests they slowed a Valley Watch seek past its test's timeout, so they run after them. Run
 * one alone with `--no-deps`.
 */
const AFTER = /(a11y|probe)\.spec\.ts$/;
/** Parallel worktrees use their own preview port without touching another checkout's server. */
const PORT=Number(process.env.SKEIN_TEST_PORT??5190);

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  // On CI, a wait for the page to reach a state allows 15 s, not 5: frames drawn in software, on runners that vary
  // about 2× between runs, can take more than a second each (PR #6). It only bounds a wait; no test measures speed with it.
  expect: { timeout: process.env.CI ? 15_000 : 5_000 },
  grepInvert: skipped.length > 0 ? new RegExp(skipped.join('|')) : undefined,
  use: { baseURL: `http://localhost:${PORT}` },
  webServer: { command: `npm run preview -- --port ${PORT}`, url: `http://localhost:${PORT}`, reuseExistingServer: !process.env.CI, timeout: 60_000 },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: AFTER },
    { name: 'after', use: { ...devices['Desktop Chrome'] }, testMatch: AFTER, dependencies: ['chromium'] },
  ],
});
