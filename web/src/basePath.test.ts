import { describe, expect, test } from 'vitest';
import { basePath } from './basePath';

describe('the app’s base path (`SKEIN_BASE`)', () => {
  test('the root without one; a project site’s path with one slash at each end, however it was written', () => {
    expect([undefined, '', '/', '  '].map(basePath)).toEqual(['/', '/', '/', '/']);
    expect(['/skein/', '/skein', 'skein/', 'skein', '/a/b-c/', '/v0.1/'].map(basePath)).toEqual(['/skein/', '/skein/', '/skein/', '/skein/', '/a/b-c/', '/v0.1/']);
  });

  test('a value that is no plain path is refused: an address, a query, a parent directory, a doubled slash, a backslash', () => {
    for (const raw of ['https://host/skein/', '//host/skein/', '/skein/?x', '/skein/#x', '/../skein/', '/skein/../', '/./', '/skein//x/', '\\skein\\', '/sk ein/']) {
      expect(() => basePath(raw), raw).toThrow(/SKEIN_BASE/);
    }
    // Git Bash on Windows turns `/skein/` into a Windows path before the build sees it: refused, with the way round it.
    expect(() => basePath('C:/Program Files/Git/skein/')).toThrow('write SKEIN_BASE=skein');
    expect(() => basePath('https://host/skein/')).not.toThrow('write SKEIN_BASE=skein');
  });
});
