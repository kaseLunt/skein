import { expect, test } from 'vitest';
import { formatClock, formatSpan } from './format';
import { outsideFace } from './glyphs';

test('a moment of the run reads as mission time, T+mm:ss (TR2); a length as mm:ss; both in Plex Mono', () => {
  expect([formatClock(0, 10), formatClock(605, 10), formatClock(12000, 10), formatSpan(12000, 10)]).toEqual(['T+00:00', 'T+01:00', 'T+20:00', '20:00']);
  expect(outsideFace(`${formatClock(11999, 10)} / ${formatSpan(12000, 10)}`, 'mono')).toEqual([]);
});
