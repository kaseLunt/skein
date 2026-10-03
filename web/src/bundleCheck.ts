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
  /** A chunk's code, as written. */
  code?: string;
}

/** Each static import of another chunk by an entry chunk, as `entry imports chunk`; none in a sound build. */
export function startChunkImports(bundle: Record<string, BundledFile>): string[] {
  return Object.values(bundle).flatMap((f) => (f.type === 'chunk' && f.isEntry ? (f.imports ?? []).map((i) => `${f.fileName} imports ${i}`) : []));
}

/**
 * The bundle's three.js rule (Task 7a; its review's I-1): the scene's canvas (`scene/SkeinCanvas.tsx`) registers only the
 * classes the scene writes as JSX, so the bundler shakes three's core down to what the scene and the renderer use, 53 KB
 * of gzip less. Whatever keeps the whole catalogue brings that back past every source check and under the budget: r3f's
 * own `Canvas`, which registers the THREE namespace, imported lazily or not, or the namespace read as a value
 * (`Object.keys(THREE)`). These four classes are in a build only then: the scene never draws a torus knot, an icosahedron
 * or a sound. `vite.config.ts` fails the build on any of them.
 */
export const CATALOGUE_CANARIES = ['TorusKnotGeometry', 'IcosahedronGeometry', 'AudioListener', 'PositionalAudio'] as const;

/**
 * Each canary a chunk keeps, as `chunk keeps Name (how)`; none in a sound build. Kept means its class (the constructor's
 * `this.type = 'Name'`, which a minifier keeps where it renames the class) or the THREE namespace's getter for it
 * (`Name: () => …`, its one trace where the class sets no type). A bare name, in a string or a comment, is neither.
 */
export function catalogueKept(bundle: Record<string, BundledFile>): string[] {
  return Object.values(bundle).flatMap((f) => {
    if (f.type !== 'chunk' || f.code === undefined) return [];
    const code = f.code;
    return CATALOGUE_CANARIES.flatMap((name) => {
      const how = [
        new RegExp(String.raw`\.type\s*=\s*([\x60'"])${name}\1`).test(code) ? 'its class' : null,
        new RegExp(String.raw`(?<![\w$.])${name}\s*:\s*\(\s*\)\s*=>`).test(code) ? 'the THREE namespace' : null,
      ].filter((h) => h !== null);
      return how.length > 0 ? [`${f.fileName} keeps ${name} (${how.join(', ')})`] : [];
    });
  });
}
