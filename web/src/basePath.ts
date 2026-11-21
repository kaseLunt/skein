/*
 * Where the site is served, as the build is told it. Read by `vite.config.ts` at build time; no part of the app, which
 * reads the result as Vite's `BASE_URL`.
 */

/**
 * The app's base path as the build was given it (`SKEIN_BASE`): `/` without one, else the path with one slash at each
 * end, so `/skein`, `skein/`, `skein` and `/skein/` are the same site under `/skein/`. A value that is no plain path (an
 * address, a query, a `..`) is refused: every file's URL is built on it. Git Bash on Windows rewrites an argument that
 * begins with a slash into a Windows path (`/skein/` arrives as `C:/Program Files/Git/skein/`); that is refused too, in
 * words that say to write it without the slash.
 */
export function basePath(raw: string | undefined): string {
  const given = raw?.trim() ?? '';
  if (given === '' || given === '/') return '/';
  if (!/^\/?[A-Za-z0-9._~-]+(\/[A-Za-z0-9._~-]+)*\/?$/.test(given) || given.split('/').includes('..') || given.split('/').includes('.')) {
    const rewritten = /^[A-Za-z]:[\\/]/.test(given) ? ' (a shell rewrote the leading slash into a Windows path: write SKEIN_BASE=skein)' : '';
    throw new Error(`SKEIN_BASE must be a path such as /skein/: ${given}${rewritten}`);
  }
  return `/${given.replace(/^\/|\/$/g, '')}/`;
}
