import { describe, expect, test } from 'vitest';
import { DEFAULT_SCENARIO, startFlags, startParams } from './startParams';

describe('the URL a session starts from (U14)', () => {
  test('the scenario and seed: the default scenario and seed 1 without either', () => {
    expect(startParams('?scenario=/cut-off.json&seed=7')).toEqual({ scenario: '/cut-off.json', seed: 7n });
    expect(startParams('')).toEqual({ scenario: DEFAULT_SCENARIO, seed: 1n });
  });

  test('the lens, the Comms layer and a second to seek to: Truth, Comms on and T+06:00 from the URL; the picture, off and none without', () => {
    expect(startFlags('?lens=truth&comms=1&at=360')).toEqual({ lens: 'truth', comms: true, at: 360 });
    expect(startFlags('')).toEqual({ lens: 'picture', comms: false, at: null });
  });

  test('a negative or unreadable second is ignored, and so is View as, which needs a drone', () => {
    expect([startFlags('?at=-5').at, startFlags('?at=x').at]).toEqual([null, null]);
    expect(startFlags('?lens=view').lens).toBe('picture');
  });
});
