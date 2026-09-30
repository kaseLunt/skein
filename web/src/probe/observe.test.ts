import { expect, test } from 'vitest';
import { probeRequested } from './observe';

test('the URL asks for the probe with ?probe=1 or ?probe=light; ?probe=0 is off, as ?lookahead=0 is', () => {
  expect(probeRequested('?probe=1')).toBe('1');
  expect(probeRequested('?seed=1&probe=light')).toBe('light');
  expect(probeRequested('?probe=0')).toBeNull();
  expect(probeRequested('?seed=1')).toBeNull();
});
