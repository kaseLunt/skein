import { expect, test } from 'vitest';
import { CATALOGUE_CANARIES, catalogueKept, startChunkImports } from './bundleCheck';

test("the build fails when a chunk keeps a three.js class only the whole catalogue keeps, by the class or by the THREE namespace's getter for it, and never for a bare name (Task 7a review I-1)", () => {
  expect(CATALOGUE_CANARIES).toEqual(['TorusKnotGeometry', 'IcosahedronGeometry', 'AudioListener', 'PositionalAudio']);
  const chunk = (fileName: string, code: string, isEntry = true) => ({ type: 'chunk', fileName, isEntry, imports: [], code });
  // Today's build: three's classes the scene uses, and the canaries' names only where no class or namespace is (a label, a
  // comment, an object's field).
  const today = {
    'assets/index-a.js': chunk(
      'assets/index-a.js',
      'class Ke extends W{constructor(){super(),this.type=`BufferGeometry`}};const n="TorusKnotGeometry";/* AudioListener */const o={type:"IcosahedronGeometry",PositionalAudio:1};',
    ),
    'assets/index-e.css': { type: 'asset', fileName: 'assets/index-e.css', code: '.x{} /* this.type="TorusKnotGeometry" */' },
  };
  expect(catalogueKept(today)).toEqual([]);
  // r3f's own Canvas (extend(THREE)) or the namespace used as a value, minified: the classes, and the namespace's getters.
  const whole = {
    ...today,
    'assets/index-a.js': chunk(
      'assets/index-a.js',
      'xl=class e extends W{constructor(e=1,t=.4){super(),this.type=`TorusKnotGeometry`,this.parameters={radius:e}}};jd=class extends Zr{constructor(){super(),this.type=`AudioListener`}};__export(s,{Audio:()=>Md,PositionalAudio:()=>Ld,TorusKnotGeometry:()=>xl});',
    ),
  };
  expect(catalogueKept(whole)).toEqual([
    'assets/index-a.js keeps TorusKnotGeometry (its class, the THREE namespace)',
    'assets/index-a.js keeps AudioListener (its class)',
    'assets/index-a.js keeps PositionalAudio (the THREE namespace)',
  ]);
  // Unminified, in a lazily loaded chunk: its class in either quote, and a getter with spaces.
  const lazy = {
    ...today,
    'assets/Legend-b.js': chunk('assets/Legend-b.js', "class IcosahedronGeometry extends PolyhedronGeometry {\n  constructor() {\n    super();\n    this.type = 'IcosahedronGeometry';\n  }\n}\n__export(three_exports, {\n  PositionalAudio: () => PositionalAudio,\n});", false),
  };
  expect(catalogueKept(lazy)).toEqual(['assets/Legend-b.js keeps IcosahedronGeometry (its class)', 'assets/Legend-b.js keeps PositionalAudio (the THREE namespace)']);
});

test('the build fails when the entry chunk imports another chunk at start, and passes lazy chunks that import the entry (Bundle; Task 4 review m-1)', () => {
  // Today's build: the entry, two lazily loaded chunks importing it, a worker, assets.
  const today = {
    'assets/index-a.js': { type: 'chunk', fileName: 'assets/index-a.js', isEntry: true, imports: [], dynamicImports: ['assets/slotSprites-b.js', 'assets/ProbePanel-c.js'] },
    'assets/slotSprites-b.js': { type: 'chunk', fileName: 'assets/slotSprites-b.js', isEntry: false, imports: ['assets/index-a.js'] },
    'assets/ProbePanel-c.js': { type: 'chunk', fileName: 'assets/ProbePanel-c.js', isEntry: false, imports: ['assets/index-a.js'] },
    'assets/sim.worker-d.js': { type: 'asset', fileName: 'assets/sim.worker-d.js' },
    'assets/index-e.css': { type: 'asset', fileName: 'assets/index-e.css' },
  };
  expect(startChunkImports(today)).toEqual([]);
  // The split a value import of the atlas from the sprite check made: three and the symbol modules in a shared chunk the
  // entry imports at start, which the bundle loop (`index-*` only) would not count.
  const split = {
    ...today,
    'assets/index-a.js': { ...today['assets/index-a.js'], imports: ['assets/symbolGeometry-f.js'] },
    'assets/symbolGeometry-f.js': { type: 'chunk', fileName: 'assets/symbolGeometry-f.js', isEntry: false, imports: [] },
  };
  expect(startChunkImports(split)).toEqual(['assets/index-a.js imports assets/symbolGeometry-f.js']);
});
