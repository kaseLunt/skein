import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { type PulseState, pulseClock } from './pulse';
import { PULSE_MS } from './rates';

test("the strip's two pulses, the bell's and the custody figure's, each take their clock from usePulse, and the strip times nothing itself (Task 9 review m-2)", () => {
  // The code alone, comments taken out: a pulse timed from its ask again would need a timer of its own here.
  const code = readFileSync(new URL('./Hud.tsx', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  expect([code.match(/\busePulse\(\)/g)?.length ?? 0, /\bsetTimeout\(/.test(code)]).toEqual([2, false]);
});

/** A pulse's state as React would hold it: `set` applies an update at once; `commit` is the render that draws it. */
function harness() {
  const h = { state: { count: 0, on: false } as PulseState, sets: 0 };
  const clock = pulseClock((f) => {
    h.state = f(h.state);
    h.sets++;
  });
  return { h, clock, commit: () => clock.committed(h.state) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test("a pulse's PULSE_MS runs from the commit that puts its class on the page, not from the ask: a long frame between the two comes off nothing (M1.5c 96c9d80's carry)", () => {
  const { h, clock, commit } = harness();
  clock.ask();
  expect(h.state).toEqual({ count: 1, on: true });
  // A long frame (the canvas drawn in software) before React commits the class: no timer runs yet.
  vi.advanceTimersByTime(300);
  expect(vi.getTimerCount()).toBe(0);
  commit();
  vi.advanceTimersByTime(PULSE_MS - 1);
  expect(h.state.on, 'still on a millisecond short of PULSE_MS from the commit').toBe(true);
  vi.advanceTimersByTime(1);
  expect(h.state).toEqual({ count: 1, on: false });
});

test('a commit that redraws a running pulse restarts nothing; a new ask restarts it, PULSE_MS from its own commit', () => {
  const { h, clock, commit } = harness();
  clock.ask();
  commit();
  vi.advanceTimersByTime(400);
  // Another render of the same pulse (a figure read again) keeps its timer.
  commit();
  vi.advanceTimersByTime(PULSE_MS - 400);
  expect(h.state.on).toBe(false);
  // A second pulse while one runs: the first's timer comes off nothing of the second's.
  clock.ask();
  commit();
  vi.advanceTimersByTime(400);
  clock.ask();
  vi.advanceTimersByTime(250);
  commit();
  vi.advanceTimersByTime(PULSE_MS - 1);
  expect(h.state).toEqual({ count: 3, on: true });
  vi.advanceTimersByTime(1);
  expect(h.state).toEqual({ count: 3, on: false });
  expect(vi.getTimerCount()).toBe(0);
});

test('a commit with no pulse on starts nothing, and dispose leaves no timer to set state after the element goes', () => {
  const { h, clock, commit } = harness();
  commit();
  expect(vi.getTimerCount()).toBe(0);
  clock.ask();
  commit();
  const sets = h.sets;
  clock.dispose();
  vi.advanceTimersByTime(PULSE_MS * 2);
  expect([vi.getTimerCount(), h.sets]).toEqual([0, sets]);
});
