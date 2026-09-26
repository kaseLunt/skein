import { describe, expect, test } from 'vitest';
import { droneRelated, focusAlpha, linkRelated, newFocus, trackRelated, updateFocus } from './focus';
import { DIM } from './palette';

// Links (drone, origin, seq, kind): drone 3 holds (1, 0); drone 4 hands (1, 0) over; drone 5 holds (2, 7).
const links = new Float32Array([3, 1, 0, 0, 4, 1, 0, 1, 5, 2, 7, 0]);

describe('focus and context (spec §7.4, §9 rule 6)', () => {
  test('a selected drone relates to the tracks its links reach, and to nothing else', () => {
    const f = newFocus();
    updateFocus(f, { kind: 'drone', id: 3 }, links);
    expect([3, 4, 5].map((id) => droneRelated(f, id))).toEqual([true, false, false]);
    expect(trackRelated(f, 1, 0)).toBe(true);
    expect(trackRelated(f, 2, 7)).toBe(false);
    // Its own link stays; a teammate's link to the same track does not.
    expect(linkRelated(f, 3, 1, 0)).toBe(true);
    expect(linkRelated(f, 4, 1, 0)).toBe(false);
    expect(linkRelated(f, 5, 2, 7)).toBe(false);
  });

  test('a selected track relates to every drone linked to it, handovers included', () => {
    const f = newFocus();
    updateFocus(f, { kind: 'track', origin: 1, seq: 0 }, links);
    expect([3, 4, 5].map((id) => droneRelated(f, id))).toEqual([true, true, false]);
    expect(trackRelated(f, 1, 0)).toBe(true);
    expect(trackRelated(f, 2, 7)).toBe(false);
    expect([linkRelated(f, 3, 1, 0), linkRelated(f, 4, 1, 0), linkRelated(f, 5, 2, 7)]).toEqual([true, true, false]);
  });

  test('a selected track nobody holds relates only to itself', () => {
    const f = newFocus();
    updateFocus(f, { kind: 'track', origin: 9, seq: 9 }, links);
    expect([3, 4, 5].map((id) => droneRelated(f, id))).toEqual([false, false, false]);
    expect(trackRelated(f, 9, 9)).toBe(true);
  });

  test('the rest dims to 40 % in the same frame, and comes back in the same frame (no fade: §9 rule 8)', () => {
    const f = newFocus();
    updateFocus(f, null, links);
    // Nothing selected: everything at full strength, related or not.
    expect([focusAlpha(f, false), focusAlpha(f, true)]).toEqual([1, 1]);
    expect(linkRelated(f, 5, 2, 7)).toBe(true);
    updateFocus(f, { kind: 'drone', id: 3 }, links);
    expect(focusAlpha(f, false)).toBe(DIM);
    expect(focusAlpha(f, true)).toBe(1);
    expect(DIM).toBe(0.4);
    updateFocus(f, null, links);
    expect(focusAlpha(f, false)).toBe(1);
  });

  test('relations follow the links of each frame: a handoff moves them at once', () => {
    const f = newFocus();
    updateFocus(f, { kind: 'drone', id: 4 }, links);
    expect(trackRelated(f, 1, 0)).toBe(true);
    // The next frame: drone 4 has released (1, 0) and holds nothing.
    updateFocus(f, { kind: 'drone', id: 4 }, new Float32Array([3, 1, 0, 0, 5, 2, 7, 0]));
    expect(trackRelated(f, 1, 0)).toBe(false);
    expect(droneRelated(f, 4)).toBe(true);
  });
});
