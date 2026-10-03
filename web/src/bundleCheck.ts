/**
 * The bundle's start-up rule (design §7; Task 4 review m-1): the page's entry chunk imports no other chunk statically, so
 * what the page loads at start is `index-*.js` and its stylesheet, the files the bundle loop measures. A lazily loaded
 * module that reaches modules the entry holds can make the bundler move them into a shared chunk the entry imports at start:
 * the slot maps' sprite check importing the atlas by value moved three.js and the symbol modules out, 3.5 kB more gzip that
 * the loop would not have counted. `vite.config.ts` fails the build on any such import.
 */

/** A file of the built bundle, as the bundler hands it to `generateBundle`. */
export interface BundledFile {
  type: string;
  fileName: string;
  isEntry?: boolean;
  imports?: readonly string[];
}

/** Each static import of another chunk by an entry chunk, as `entry imports chunk`; none in a sound build. */
export function startChunkImports(bundle: Record<string, BundledFile>): string[] {
  return Object.values(bundle).flatMap((f) => (f.type === 'chunk' && f.isEntry ? (f.imports ?? []).map((i) => `${f.fileName} imports ${i}`) : []));
}
