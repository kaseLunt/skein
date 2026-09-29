import { describe, expect, test } from 'vitest';
import { buildEngines, freeEngines } from './engines';

/** A stand-in for `WasmSim`: it counts its frees, and can refuse to free, as a trapped object may. */
class Fake {
  frees = 0;
  constructor(
    readonly name: string,
    private readonly refuses = false,
  ) {}

  free(): void {
    if (this.refuses) throw new Error('recursive use of an object detected');
    this.frees++;
  }
}

describe("building a session's engines", () => {
  test('builds playback, then the look-ahead', () => {
    const failures: unknown[] = [];
    const { sim, ahead } = buildEngines(
      () => new Fake('playback'),
      () => new Fake('ahead'),
      (e) => failures.push(e),
    );
    expect([sim.name, ahead?.name]).toEqual(['playback', 'ahead']);
    expect(failures).toEqual([]);
  });

  test('builds no look-ahead when the page asked for none', () => {
    let built = 0;
    const { ahead } = buildEngines(
      () => new Fake('playback'),
      null,
      () => built++,
    );
    expect([ahead, built]).toEqual([null, 0]);
  });

  test('a look-ahead that cannot be built is not fatal: the session goes on without one, and hears why once', () => {
    const failures: unknown[] = [];
    const { sim, ahead } = buildEngines(
      () => new Fake('playback'),
      () => {
        throw new Error('memory access out of bounds');
      },
      (e) => failures.push(e),
    );
    expect(sim.name).toBe('playback');
    expect(sim.frees).toBe(0);
    expect(ahead).toBeNull();
    expect(failures).toEqual([new Error('memory access out of bounds')]);
  });

  test("playback's failure is the start's: it throws, and no look-ahead is built", () => {
    let aheadBuilt = false;
    expect(() =>
      buildEngines(
        () => {
          throw new Error('scenario.json: missing field `fleet`');
        },
        () => {
          aheadBuilt = true;
          return new Fake('ahead');
        },
        () => {},
      ),
    ).toThrow('missing field `fleet`');
    expect(aheadBuilt).toBe(false);
  });

  test('playback is freed when anything throws after it is built', () => {
    const playback = new Fake('playback');
    expect(() =>
      buildEngines(
        () => playback,
        () => {
          throw new Error('out of memory');
        },
        () => {
          throw new Error('the notice could not be posted');
        },
      ),
    ).toThrow('the notice could not be posted');
    expect(playback.frees).toBe(1);
  });
});

describe("freeing the last session's engines", () => {
  test('frees both', () => {
    const sim = new Fake('playback');
    const ahead = new Fake('ahead');
    freeEngines(sim, ahead);
    expect([sim.frees, ahead.frees]).toEqual([1, 1]);
    freeEngines(null, null);
  });

  test('a failed look-ahead that refuses to free is dropped all the same, and playback is still freed', () => {
    const sim = new Fake('playback');
    expect(() => freeEngines(sim, new Fake('ahead', true))).not.toThrow();
    expect(sim.frees).toBe(1);
  });

  test('a playback engine that refuses to free, after a trap in playback, is dropped all the same: the new start goes on', () => {
    const ahead = new Fake('ahead');
    expect(() => freeEngines(new Fake('playback', true), ahead)).not.toThrow();
    expect(ahead.frees).toBe(1);
  });
});
