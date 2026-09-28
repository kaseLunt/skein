import { describe, expect, test } from 'vitest';
import { usableView } from '../scene/viewLens';
import type { Frame } from '../transport/frame';
import type { DroneInfo, DroneViewResult } from '../transport/types';
import { answersFor, usableInfo } from './queryRule';

const at = (tick: number) => ({ tick }) as Frame;

describe('the one rule for drawing a drone query', () => {
  test('an answer is drawn with a frame at or after the tick it answers for, never an earlier one, and not before a first frame', () => {
    expect(answersFor(100, at(100))).toBe(true);
    expect(answersFor(100, at(250))).toBe(true);
    expect(answersFor(100, at(99))).toBe(false);
    expect(answersFor(100, null)).toBe(false);
  });

  test("the selected drone's query follows it as the View-as query does", () => {
    const info = { id: 4, tick: 3100 } as DroneInfo;
    const view = { view: { id: 4, tick: 3100 } } as DroneViewResult;
    const cases: [Frame | null, boolean][] = [
      [at(3100), true],
      [at(3140), true],
      [at(1000), false],
      [null, false],
    ];
    for (const [frame, drawn] of cases) {
      expect(usableInfo(info, frame)).toBe(drawn ? info : null);
      expect(usableView(view, frame)).toBe(drawn ? view : null);
    }
    expect(usableInfo(null, at(3100))).toBeNull();
  });
});
