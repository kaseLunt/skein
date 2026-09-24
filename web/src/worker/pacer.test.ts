import { expect, test } from 'vitest';
import { Pacer } from './pacer';

test('converts elapsed time into ticks at the chosen rate', () => {
  const p = new Pacer(0);
  expect(p.due(1000, 64)).toBe(0); // paused by default
  p.setRate(10, 0);
  expect(p.due(1000, 64)).toBe(10);
  expect(p.due(1050, 64)).toBe(0);
  expect(p.due(2000, 64)).toBe(10);
});

test('caps catch-up and rebases instead of bursting later', () => {
  const p = new Pacer(0);
  p.setRate(160, 0);
  expect(p.due(60_000, 64)).toBe(64);
  expect(p.due(60_016, 64)).toBeLessThanOrEqual(3);
});
