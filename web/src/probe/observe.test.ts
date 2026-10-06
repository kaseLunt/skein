import { expect, test } from 'vitest';
import { LONG_FRAME_MS, loafsDuring } from './measure';
import { probeRequested } from './observe';

test('the URL asks for the probe with ?probe=1 or ?probe=light; ?probe=0 is off, as ?lookahead=0 is', () => {
  expect(probeRequested('?probe=1')).toBe('1');
  expect(probeRequested('?seed=1&probe=light')).toBe('light');
  expect(probeRequested('?probe=0')).toBeNull();
  expect(probeRequested('?seed=1')).toBeNull();
});

test('long animation frames are counted inside the playback window only, over 50 ms, with the worst kept (design §7)', () => {
  const entries = [{ startTime: 90, duration: 80 }, { startTime: 110, duration: 49 }, { startTime: 120, duration: 50 }, { startTime: 130, duration: 61 }, { startTime: 400, duration: 120 }];
  expect(loafsDuring(entries, 100, 300, 50)).toEqual({ over: 1, worstMs: 61 });
  expect(loafsDuring([], 0, 1, 50)).toEqual({ over: 0, worstMs: null });
  // The budget's threshold, by default: "none over 50 ms".
  expect(LONG_FRAME_MS).toBe(50);
  expect(loafsDuring(entries, 100, 300)).toEqual({ over: 1, worstMs: 61 });
});
