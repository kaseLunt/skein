import { describe, expect, test } from 'vitest';
import { DEFAULT_SCENARIO, replayInputs, scenarioFileUrl, startFlags, startParams, tourCheckpointUrl } from './startParams';

describe('the URL a session starts from (U14)', () => {
  test('the scenario and seed: the default scenario and seed 1 without either', () => {
    expect(startParams('?scenario=/cut-off.json&seed=7')).toEqual({ scenario: '/cut-off.json', seed: 7n });
    expect(startParams('')).toEqual({ scenario: DEFAULT_SCENARIO, seed: 1n });
  });

  test('a scenario is a file under the app’s base on the page’s own site: at the root, and under /skein/ for a site on a sub-path, the leading slash meaning the base', () => {
    const [root, sub] = ['https://skein.example', 'https://kaselunt.github.io'];
    expect(scenarioFileUrl('/valley-watch.json', '/', root)).toBe('https://skein.example/valley-watch.json');
    expect(scenarioFileUrl(DEFAULT_SCENARIO, '/skein/', sub)).toBe('https://kaselunt.github.io/skein/valley-watch.json');
    // With the slash or without, every scene the guide links to, and a file in a folder of the base.
    for (const name of ['valley-watch', 'valley-watch-contested', 'cut-off', 'far-valleys', 'crossing', 'ridge-handoff']) {
      expect([scenarioFileUrl(`/${name}.json`, '/skein/', sub), scenarioFileUrl(`${name}.json`, '/skein/', sub)], name).toEqual(Array(2).fill(`https://kaselunt.github.io/skein/${name}.json`));
      expect(scenarioFileUrl(`/${name}.json`, '/', root), name).toBe(`https://skein.example/${name}.json`);
    }
    expect(scenarioFileUrl('/tiles/valley-of-fire/tile.json', '/skein/', sub)).toBe('https://kaselunt.github.io/skein/tiles/valley-of-fire/tile.json');
    // A `..` that stays under the base is the same site's file; a fragment is dropped; spaces round the value too.
    expect(scenarioFileUrl('/tiles/../cut-off.json#x', '/skein/', sub)).toBe('https://kaselunt.github.io/skein/cut-off.json');
    expect(scenarioFileUrl('  /cut-off.json ', '/skein/', sub)).toBe('https://kaselunt.github.io/skein/cut-off.json');
    // The scenario's own files are named relative to it, so they resolve under the base too.
    expect(new URL('tiles/valley-of-fire/tile.json', scenarioFileUrl('/cut-off.json', '/skein/', sub)).href).toBe('https://kaselunt.github.io/skein/tiles/valley-of-fire/tile.json');
  });

  test('a scenario that names or resolves to another place is refused, in words the failed load shows: another site’s address, two slashes, a backslash, a `..` out of the base', () => {
    const refused: [string, string][] = [
      // An address with a scheme: someone else's server, or a document written into the link.
      ['https://evil.invalid/x.json', 'is an address'],
      ['http://evil.invalid/x.json', 'is an address'],
      ['HTTPS://evil.invalid/x.json', 'is an address'],
      ['  https://evil.invalid/x.json', 'is an address'],
      ['data:application/json,{}', 'is an address'],
      ['blob:https://evil.invalid/1', 'is an address'],
      ['javascript:alert(1)', 'is an address'],
      ['file:///etc/passwd', 'is an address'],
      // Another host, as a browser reads it: two slashes, and the backslash forms it treats as slashes.
      ['//evil.invalid/x.json', 'is not a path of this site'],
      ['///evil.invalid/x.json', 'is not a path of this site'],
      ['\\\\evil.invalid\\x.json', 'is not a path of this site'],
      ['/\\evil.invalid/x.json', 'is not a path of this site'],
      ['\\/evil.invalid/x.json', 'is not a path of this site'],
      ['https:\\\\evil.invalid/x.json', 'is an address'],
      // A tab or a line break, which the URL parser drops: `ht\ttps://…` would read as `https://…`.
      ['ht\ttps://evil.invalid/x.json', 'is not a path of this site'],
      ['/\n/evil.invalid/x.json', 'is not a path of this site'],
      // Out of the base: up from it, plainly or percent-encoded, and by a slash after a space the parser drops.
      ['../other-site/x.json', 'is outside this site'],
      ['/../x.json', 'is outside this site'],
      ['/tiles/../../x.json', 'is outside this site'],
      ['/%2e%2e/x.json', 'is outside this site'],
      ['/.%2E/other-site/x.json', 'is outside this site'],
      ['/ /other-site/x.json', 'is outside this site'],
      // No file at all.
      ['', 'names no file'],
      ['   ', 'names no file'],
    ];
    for (const [value, why] of refused) {
      expect(() => scenarioFileUrl(value, '/skein/', 'https://kaselunt.github.io'), JSON.stringify(value)).toThrow(why);
    }
    // At the root there is no "above the base", so a `..` stays on the site; every other form is refused there too.
    for (const [value, why] of refused.filter(([, w]) => w !== 'is outside this site')) {
      expect(() => scenarioFileUrl(value, '/', 'https://skein.example'), JSON.stringify(value)).toThrow(why);
    }
    expect(scenarioFileUrl('/../x.json', '/', 'https://skein.example')).toBe('https://skein.example/x.json');
    // Whatever is let through is on the page's own site, under the base: nothing here reaches evil.invalid.
    const tried = [...refused.map(([v]) => v), '/cut-off.json', 'x/../../skein/cut-off.json', '/%5cevil.invalid/x.json', '/@evil.invalid/x.json', '/evil.invalid:80/x.json'];
    const resolved = (value: string): string | null => {
      try {
        return scenarioFileUrl(value, '/skein/', 'https://kaselunt.github.io');
      } catch {
        return null;
      }
    };
    const through = tried.map(resolved).filter((url) => url !== null);
    expect(through.length).toBeGreaterThanOrEqual(4);
    for (const url of through) expect([new URL(url).origin, new URL(url).pathname.startsWith('/skein/')], url).toEqual(['https://kaselunt.github.io', true]);
    // The words name the value, the base and a file that works; a long value is cut short.
    expect(() => scenarioFileUrl('https://evil.invalid/x.json', '/skein/', 'https://kaselunt.github.io')).toThrow('the scenario "https://evil.invalid/x.json" is an address, not a file of this site. ?scenario= takes a file of this site by its path under /skein/, such as /valley-watch.json');
    expect(() => scenarioFileUrl(`//${'a'.repeat(500)}`, '/', 'https://skein.example')).toThrow(`the scenario "//${'a'.repeat(78)}" is not a path`);
  });

  test('a replay’s inputs carry no address: each entry decodes to numbers, booleans and a watch area’s name, and anything else in it is left behind', () => {
    const inputs = [
      { tick: 10, input: { AddWatchArea: { name: 'https://evil.invalid/a', priority: 1, polygon: [{ e: 0, n: 0 }, { e: 10, n: 0 }, { e: 10, n: 10 }], url: 'https://evil.invalid/b' } }, src: 'https://evil.invalid/c' },
      { tick: 20, exercise: { PlaceJammer: { site: { e: 100, n: 200 }, power_w: 1, scenario: 'https://evil.invalid/d' } } },
      { tick: 30, input: { SetPatrolArea: { center: { e: 1, n: 2 }, radius: 300, terrain: '//evil.invalid/e' } } },
    ];
    const decoded = replayInputs(`?inputs=${encodeURIComponent(JSON.stringify(inputs))}`);
    // The decoders build each entry from its known fields: the extra ones, addresses or not, are not carried on.
    expect(decoded).toEqual([
      { tick: 10, input: { AddWatchArea: { name: 'https://evil.invalid/a', priority: 1, polygon: [{ e: 0, n: 0 }, { e: 10, n: 0 }, { e: 10, n: 10 }] } } },
      { tick: 20, exercise: { PlaceJammer: { site: { e: 100, n: 200 }, power_w: 1 } } },
      { tick: 30, input: { SetPatrolArea: { center: { e: 1, n: 2 }, radius: 300 } } },
    ]);
    // The one string a replay carries is a watch area's name, which the page shows as words and the engine as a label.
    const strings: string[] = [];
    JSON.stringify(decoded, (_k, v) => (typeof v === 'string' && strings.push(v), v));
    expect(strings).toEqual(['https://evil.invalid/a']);
    // An entry that is neither an input nor an exercise is refused, as is a list that is none.
    expect(() => replayInputs(`?inputs=${encodeURIComponent(JSON.stringify([{ tick: 1, fetch: 'https://evil.invalid/' }]))}`)).toThrow('exactly one input or exercise');
    expect(() => replayInputs(`?inputs=${encodeURIComponent('"https://evil.invalid/"')}`)).toThrow('must be a list');
  });

  test('the lens, the Comms layer and a second to seek to: Truth, Comms on and T+06:00 from the URL; the picture, off and none without', () => {
    expect(startFlags('?lens=truth&comms=1&at=360')).toEqual({ lens: 'truth', comms: true, at: 360, play: false });
    expect(startFlags('')).toEqual({ lens: 'picture', comms: false, at: null, play: true });
  });

  test('a negative or unreadable second is ignored, and so is View as, which needs a drone', () => {
    expect([startFlags('?at=-5').at, startFlags('?at=x').at]).toEqual([null, null]);
    expect(startFlags('?lens=view').lens).toBe('picture');
  });

  test('a second to seek to opens paused there, where Space or Play plays it; the probe plays from it; any other start plays', () => {
    // Paused at the second the URL names, whatever else it asks.
    expect(['?at=360', '?scenario=/cut-off.json&seed=1&at=360', '?at=0', '?at=360&lens=truth&comms=1', '?at=360&probe=0'].map((q) => startFlags(q).play)).toEqual([false, false, false, false, false]);
    // The §8.2 probe measures its playback from that second, so it plays from it, as it did before.
    expect(['?at=360&probe=1', '?scenario=/cut-off.json&seed=1&at=360&lens=truth&comms=1&probe=light'].map((q) => startFlags(q).play)).toEqual([true, true]);
    // No second, or one refused: the session plays at its start, as it always has.
    expect(['', '?seed=1', '?lens=truth&comms=1', '?at=-5', '?at=soon', '?probe=1'].map((q) => startFlags(q).play)).toEqual([true, true, true, true, true, true]);
  });

  test('a guided tour URL resolves its pre-baked checkpoint under the app base; non-tour URLs ask for none', () => {
    expect(tourCheckpointUrl('?tour=1', '/', 'https://skein.example')).toBe('https://skein.example/tour/step-1.bin');
    expect(tourCheckpointUrl('?scenario=/stranded.json&seed=1&at=17&tour=5', '/skein/', 'https://kaselunt.github.io')).toBe('https://kaselunt.github.io/skein/tour/step-5.bin');
    expect(tourCheckpointUrl('', '/skein/', 'https://kaselunt.github.io')).toBeUndefined();
    expect(tourCheckpointUrl('?scenario=/valley-watch.json&at=363&probe=1', '/', 'https://skein.example')).toBeUndefined();
    expect(tourCheckpointUrl('?tour=99', '/', 'https://skein.example')).toBeUndefined();
  });
});
