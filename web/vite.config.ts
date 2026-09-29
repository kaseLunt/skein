/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';

/**
 * The commit the app is built from, which every §8.2 probe result carries (`__BUILD_COMMIT__`):
 * `git rev-parse --short HEAD`, marked `-dirty` when tracked files differ from it, so a result
 * measured on uncommitted code says so; `unknown` where git cannot tell.
 */
function buildCommit(): string {
  const git = (args: string) => execSync(`git ${args}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    const head = git('rev-parse --short HEAD');
    return git('status --porcelain --untracked-files=no') === '' ? head : `${head}-dirty`;
  } catch {
    return 'unknown';
  }
}

export default defineConfig({
  plugins: [react()],
  define: { __BUILD_COMMIT__: JSON.stringify(buildCommit()) },
  // Scenario and tile files are served straight from the repository's scenarios/ directory.
  publicDir: '../scenarios',
  worker: { format: 'es' },
  server: { port: 5190, strictPort: true },
  test: { include: ['src/**/*.test.ts'] },
});
