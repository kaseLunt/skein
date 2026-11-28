/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Plugin, defineConfig } from 'vite';
import { basePath } from './src/basePath.ts';
import { catalogueKept, startChunkImports } from './src/bundleCheck.ts';
import { PREVIEW_IMAGE, previewTags, siteUrl } from './src/sitePreview.ts';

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

/**
 * What a pasted link to the site shows (`src/sitePreview.ts`): the tags that need the site's address, added to the page
 * where the build is given one (`VITE_SITE_URL`), and the preview image beside the page at its stable name. The image
 * lives in `web/`, not in `scenarios/` with the files the app fetches, so the build emits it itself. A build told the
 * site's address without the image to point at fails: every pasted link would show a broken one.
 */
const sitePreview: Plugin = {
  name: 'site-preview',
  transformIndexHtml: () => previewTags(process.env.VITE_SITE_URL),
  generateBundle() {
    const image = fileURLToPath(new URL(`./${PREVIEW_IMAGE.file}`, import.meta.url));
    if (existsSync(image)) this.emitFile({ type: 'asset', fileName: PREVIEW_IMAGE.file, source: readFileSync(image) });
    else if (siteUrl(process.env.VITE_SITE_URL) !== null) this.error(`VITE_SITE_URL is set, so the page links to ${PREVIEW_IMAGE.file}, and web/${PREVIEW_IMAGE.file} is missing`);
  },
};

const tourCheckpoints: Plugin = {
  name: 'tour-checkpoints',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (!req.url || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
      const rawPath = req.url.split('?')[0];
      const base = server.config.base || '/';
      const rel = rawPath.startsWith(base) ? rawPath.slice(base.length) : rawPath.replace(/^\//, '');
      const m = /^tour\/(step-[1-5]\.bin)$/.exec(rel);
      if (!m) return next();
      const file = fileURLToPath(new URL(`./tour/${m[1]}`, import.meta.url));
      if (!existsSync(file)) return next();
      const body = readFileSync(file);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', body.byteLength);
      res.end(req.method === 'HEAD' ? undefined : body);
    });
  },
  generateBundle() {
    for (let n = 1; n <= 5; n++) {
      const file = fileURLToPath(new URL(`./tour/step-${n}.bin`, import.meta.url));
      if (existsSync(file)) {
        this.emitFile({ type: 'asset', fileName: `tour/step-${n}.bin`, source: readFileSync(file) });
      }
    }
  },
};

export default defineConfig({
  // Where the site is served: `/`, or a sub-path such as `/skein/` for a project site (`SKEIN_BASE`). Every file the page
  // loads is under it: the scripts, the worker, the WASM, the fonts, and the scenarios (`scenarioFileUrl`).
  base: basePath(process.env.SKEIN_BASE),
  plugins: [react(), oneStartChunk, noWholeThree, sitePreview, tourCheckpoints],
  define: { __BUILD_COMMIT__: JSON.stringify(buildCommit()) },
  // Scenario and tile files are served straight from the repository's scenarios/ directory.
  publicDir: '../scenarios',
  worker: { format: 'es' },
  server: { port: 5190, strictPort: true },
  test: { include: ['src/**/*.test.ts'] },
});
