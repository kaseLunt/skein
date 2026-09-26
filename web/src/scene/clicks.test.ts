import { describe, expect, test } from 'vitest';
import { CLICK_SLOP_PX, ClickTracker } from './clicks';

describe('ClickTracker', () => {
  test('a press released near where it went down, never straying past the slop, is a click', () => {
    const t = new ClickTracker();
    t.down(100, 100, true);
    t.move(102, 99);
    t.move(103, 102);
    expect(t.up(101, 101)).toBe(true);
    // Just inside the slop still counts.
    t.down(0, 0, true);
    expect(t.up(CLICK_SLOP_PX, 0)).toBe(true);
  });

  test('a drag that comes back to where it started is still a drag', () => {
    const t = new ClickTracker();
    t.down(100, 100, true);
    t.move(140, 130);
    t.move(100, 100);
    expect(t.up(100, 100)).toBe(false);
  });

  test('a release far from the press is a drag, even with no move reported in between', () => {
    const t = new ClickTracker();
    t.down(100, 100, true);
    expect(t.up(100 + CLICK_SLOP_PX + 1, 100)).toBe(false);
  });

  test('a press that did not count, a cancelled press and a release with no press are never clicks', () => {
    const t = new ClickTracker();
    t.down(10, 10, false);
    expect(t.up(10, 10)).toBe(false);
    t.down(10, 10, true);
    t.cancel();
    expect(t.up(10, 10)).toBe(false);
    expect(t.up(10, 10)).toBe(false);
  });
});
