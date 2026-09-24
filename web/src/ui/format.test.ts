import { expect, test } from 'vitest';
import { formatClock } from './format';

test('formats ticks as minutes and seconds', () => {
  expect(formatClock(0, 10)).toBe('00:00');
  expect(formatClock(605, 10)).toBe('01:00');
  expect(formatClock(12000, 10)).toBe('20:00');
});
