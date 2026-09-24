import { describe, expect, test } from 'vitest';
import { type FetchLike, loadScenario } from './load';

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

  test('names the missing file', async () => {
    await expect(loadScenario(fakeFetch({ '/s.json': scenario }), '/s.json', 'http://x/')).rejects.toThrow(
      /could not load terrain header \(http:\/\/x\/tiles\/t\/tile\.json\): HTTP 404/,
    );
  });

  test('rejects a scenario that is not JSON', async () => {
    await expect(loadScenario(fakeFetch({ '/s.json': '<html>' }), '/s.json', 'http://x/')).rejects.toThrow(
      /scenario http:\/\/x\/s\.json is not valid JSON/,
    );
  });
});
