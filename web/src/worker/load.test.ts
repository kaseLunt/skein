import { describe, expect, test } from 'vitest';
import { type FetchLike, loadScenario, sessionTerrain, withFileUrl } from './load';

function fakeFetch(files: Record<string, string | Uint8Array>): FetchLike {
  return async (url) => {
    const path = new URL(url).pathname;
    const body = files[path];
    return {
      ok: body !== undefined,
      status: body === undefined ? 404 : 200,
      text: async () => (typeof body === 'string' ? body : ''),
      arrayBuffer: async () => (body instanceof Uint8Array ? (body.slice().buffer as ArrayBuffer) : new ArrayBuffer(0)),
    };
  };
}

/** Like Vite's dev and preview servers: a missing path answers 200 with the app's index.html. */
function spaFetch(files: Record<string, string | Uint8Array>): FetchLike {
  const real = fakeFetch(files);
  const page = '<!doctype html><html></html>';
  return async (url) => {
    if (files[new URL(url).pathname] !== undefined) return real(url);
    return {
      ok: true,
      status: 200,
      headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'text/html; charset=utf-8' : null) },
      text: async () => page,
      arrayBuffer: async () => new TextEncoder().encode(page).buffer as ArrayBuffer,
    };
  };
}

const scenario = JSON.stringify({ name: 'S', terrain: 'tiles/t/tile.json', roads: 'tiles/t/roads.json' });
const header = JSON.stringify({ heights: 'height.u16' });
const roads = JSON.stringify({ format: 'skein-roads-v1', nodes: [], edges: [] });

describe('loadScenario', () => {
  test('resolves terrain and roads relative to the scenario file', async () => {
    const loaded = await loadScenario(
      fakeFetch({
        '/s.json': scenario,
        '/tiles/t/tile.json': header,
        '/tiles/t/height.u16': new Uint8Array([1, 2, 3, 4]),
        '/tiles/t/roads.json': roads,
      }),
      '/s.json',
      'http://localhost:5190/index.html',
    );
    expect(loaded.scenario.name).toBe('S');
    expect(Array.from(loaded.heights)).toEqual([1, 2, 3, 4]);
    expect(loaded.roads.format).toBe('skein-roads-v1');
  });

  test("gives the session the tile's header URL as the worker resolved it, so what lies beside the tile loads from there (Task 8 review M3)", async () => {
    // A worker resolves the scenario against its own script, not the page: here a relative path, from the built worker.
    const loaded = await loadScenario(
      fakeFetch({
        '/app/scenarios/s.json': scenario,
        '/app/scenarios/tiles/t/tile.json': header,
        '/app/scenarios/tiles/t/height.u16': new Uint8Array([1, 2, 3, 4]),
        '/app/scenarios/tiles/t/roads.json': roads,
      }),
      '../scenarios/s.json',
      'http://x/app/assets/sim.worker-abc.js',
    );
    const terrain = sessionTerrain(loaded);
    expect(terrain.url).toBe('http://x/app/scenarios/tiles/t/tile.json');
    expect(terrain.header).toEqual({ heights: 'height.u16' });
    // Little-endian 16-bit samples, in a buffer of their own (it is transferred to the page).
    expect(Array.from(terrain.heights)).toEqual([0x0201, 0x0403]);
    expect(terrain.heights.buffer).not.toBe(loaded.heights.buffer);
  });

  test('names the missing file', async () => {
    await expect(loadScenario(fakeFetch({ '/s.json': scenario }), '/s.json', 'http://x/')).rejects.toThrow(
      /could not load terrain header \(http:\/\/x\/tiles\/t\/tile\.json\): HTTP 404/,
    );
  });

  test('treats an HTML page served for a missing data file as not found', async () => {
    await expect(loadScenario(spaFetch({ '/s.json': scenario }), '/s.json', 'http://x/')).rejects.toThrow(
      'could not load terrain header (http://x/tiles/t/tile.json): not found (server returned an HTML page)',
    );
    const withoutHeights = { '/s.json': scenario, '/tiles/t/tile.json': header, '/tiles/t/roads.json': roads };
    await expect(loadScenario(spaFetch(withoutHeights), '/s.json', 'http://x/')).rejects.toThrow(
      'could not load terrain heights (http://x/tiles/t/height.u16): not found (server returned an HTML page)',
    );
  });

  test('rejects a scenario that is not JSON', async () => {
    await expect(loadScenario(fakeFetch({ '/s.json': '<html>' }), '/s.json', 'http://x/')).rejects.toThrow(
      /scenario http:\/\/x\/s\.json is not valid JSON/,
    );
  });
});

describe('withFileUrl', () => {
  const urls = {
    scenario: 'http://x/s.json',
    header: 'http://x/t/tile.json',
    heights: 'http://x/t/height.u16',
    roads: 'http://x/t/roads.json',
  };
  // Message texts as `ScenarioError`'s Display writes them.
  test.each([
    ['scenario JSON: unknown field `surprise`', urls.scenario],
    ['invalid scenario: duration_s must be positive, found 0', urls.scenario],
    ['terrain: expected 32768 bytes of heights, found 100', urls.heights],
    ['terrain: expected 4 height samples, found 3', urls.heights],
    ['terrain: terrain contains a non-finite height', urls.heights],
    ['terrain: terrain header: missing field `height_scale_m`', urls.header],
    ['terrain: terrain must be at least 2 × 2 samples, found 1 × 5', urls.header],
    ['terrain: terrain of 4294967295 × 4294967295 samples is too large', urls.header],
    ['roads: roads JSON: EOF while parsing a list at line 1 column 1', urls.roads],
    ['roads: road edge 3 has zero length', urls.roads],
  ])('%s', (message, url) => {
    expect(withFileUrl(message, urls)).toBe(`${url}: ${message}`);
  });

  test('leaves other messages unchanged', () => {
    expect(withFileUrl('unreachable', urls)).toBe('unreachable');
  });
});
