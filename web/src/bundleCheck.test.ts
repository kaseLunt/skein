import { expect, test } from 'vitest';
import { startChunkImports } from './bundleCheck';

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
