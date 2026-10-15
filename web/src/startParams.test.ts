import { describe, expect, test } from 'vitest';
import { DEFAULT_SCENARIO, startFlags, startParams } from './startParams';

describe('the URL a session starts from (U14)', () => {
  test('the scenario and seed: the default scenario and seed 1 without either', () => {
    expect(startParams('?scenario=/cut-off.json&seed=7')).toEqual({ scenario: '/cut-off.json', seed: 7n });
    expect(startParams('')).toEqual({ scenario: DEFAULT_SCENARIO, seed: 1n });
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
});
