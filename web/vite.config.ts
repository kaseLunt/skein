/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import { type Plugin, defineConfig } from 'vite';
import { basePath } from './src/basePath.ts';
import { catalogueKept, startChunkImports } from './src/bundleCheck.ts';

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

/** Fails the build when the entry chunk imports another chunk at start: the start-up load is `index-*` alone (`src/bundleCheck.ts`). */
const oneStartChunk: Plugin = {
  name: 'one-start-chunk',
  apply: 'build',
  generateBundle(_options, bundle) {
    const split = startChunkImports(bundle);
    if (split.length > 0) this.error(`the entry chunk loads another chunk at start (${split.join('; ')}): lazily loaded code reaches what the entry holds (src/bundleCheck.ts)`);
  },
};

/**
 * Fails the build when a chunk keeps a three.js class only the whole catalogue keeps: something registers or reads all of
 * THREE, as r3f's own `Canvas` does, and the 53 KB the scene's canvas saved are back (`src/bundleCheck.ts`).
 */
const noWholeThree: Plugin = {
  name: 'no-whole-three',
  apply: 'build',
  generateBundle(_options, bundle) {
    const kept = catalogueKept(bundle);
    if (kept.length > 0) this.error(`the bundle keeps three.js classes the scene never draws (${kept.join('; ')}): something registers or reads the whole THREE namespace, as r3f's own Canvas does; render the scene's canvas, SkeinCanvas, and import three's classes by name (src/bundleCheck.ts)`);
  },
};

export default defineConfig({
  // Where the site is served: `/`, or a sub-path such as `/skein/` for a project site (`SKEIN_BASE`). Every file the page
  // loads is under it: the scripts, the worker, the WASM, the fonts, and the scenarios (`scenarioFileUrl`).
  base: basePath(process.env.SKEIN_BASE),
  plugins: [react(), oneStartChunk, noWholeThree],
  define: { __BUILD_COMMIT__: JSON.stringify(buildCommit()) },
  // Scenario and tile files are served straight from the repository's scenarios/ directory.
  publicDir: '../scenarios',
  worker: { format: 'es' },
  server: { port: 5190, strictPort: true },
  test: { include: ['src/**/*.test.ts'] },
});
