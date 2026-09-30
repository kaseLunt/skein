import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { AREA_PRIORITIES, AREA_WEIGHTS, DEFAULT_AREA_WEIGHT, priorityLabel } from './priority';

describe('area priorities read as operations rank them: P1 is the highest weight (cold visitor #11)', () => {
  test('the weights in use, highest first, display as P1 (high) and P2 (normal)', () => {
    expect(AREA_PRIORITIES).toEqual([
      { weight: 2, label: 'P1', name: 'high' },
      { weight: 1, label: 'P2', name: 'normal' },
    ]);
    expect([priorityLabel(2), priorityLabel(1)]).toEqual(['P1', 'P2']);
  });

  test("a drawn area is P1 (high), the engine's weight 2 that M1c's form sent, unless the operator lowers it", () => {
    expect(DEFAULT_AREA_WEIGHT).toBe(2);
    expect(priorityLabel(DEFAULT_AREA_WEIGHT)).toBe('P1');
  });

  test('a weight outside those in use shows as its weight: no rank is invented', () => {
    expect(priorityLabel(1.5)).toBe('weight 1.5');
    expect(priorityLabel(3)).toBe('weight 3');
  });

  test('every committed scenario weighs its areas only with the weights ranked here', () => {
    const dir = new URL('../../../scenarios/', import.meta.url);
    const weights = readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .flatMap((f) => {
        const s = JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as { areas?: { priority: number }[] };
        return Array.isArray(s.areas) ? s.areas.map((a) => a.priority) : [];
      });
    expect(weights.length).toBeGreaterThan(0);
    expect(weights.filter((w) => !(AREA_WEIGHTS as readonly number[]).includes(w))).toEqual([]);
  });
});
