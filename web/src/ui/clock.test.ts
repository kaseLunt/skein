import { expect, test } from 'vitest';
import { useStore } from '../state/store';
import type { Frame } from '../transport/frame';
import { clock } from './clock';
import type { TimeState } from './hudMath';

const at = (tick: number, preview = false): Frame => {
  const none = new Float32Array(0);
  return { tick, drones: none, vehicles: none, fleet: none, tracks: none, links: none, contact: none, radioLinks: none, mesh: none, events: [], stats: { stepMs: 0, ticksStepped: 1, droneMessages: 0, preview, at: 0, horizon: tick } };
};

// This pins the mechanism only: every listener reads one sample. C1's real pin is the smoke test
// "the header and the timeline show one clock…", which reads both clocks on screen at 16×; two
// listeners on one clock cannot disagree, so that test fails only if a clock samples on its own.
test('every reader of the clock gets the same sample: where the timeline stands, a settling seek at its target', () => {
  const heard: number[] = [];
  const offA = clock.subscribe(() => heard.push(clock.read()));
  const offB = clock.subscribe(() => heard.push(clock.read()));
  useStore.setState({ curr: at(3100), seekTo: null });
  clock.sample();
  expect(heard).toEqual([3100, 3100]);
  // A seek on its way shows its target, not the snapshot the stage shows first.
  useStore.setState({ curr: at(1000), seekTo: 1077 });
  clock.sample();
  expect(heard).toEqual([3100, 3100, 1077, 1077]);
  // No change, no news.
  clock.sample();
  expect(heard).toHaveLength(4);
  offA();
  offB();
});

test('the time state is read in the same sample: a seek behind the head tells the readers once, the tick and REPLAY together', () => {
  // At the head (the worker's horizon), paused; the run's length unknown here, so it never ends.
  useStore.setState({ curr: at(3000), seekTo: null, seekSince: null, horizon: 3000, session: null });
  const heard: [number, TimeState][] = [];
  const off = clock.subscribe(() => heard.push([clock.read(), clock.time()]));
  expect(clock.time()).toEqual({ kind: 'head' });
  // A seek back starts: the clock, the chip and the head mark all move with it, at once and in one notification.
  useStore.setState({ seekTo: 1000 });
  expect(heard).toEqual([[1000, { kind: 'replay', head: 3000 }]]);
  // The tick moves on, the state does not: the same object, so its readers do not re-render for it.
  const replay = clock.time();
  useStore.setState({ seekTo: 1100 });
  expect(heard).toHaveLength(2);
  expect(clock.time()).toBe(replay);
  // Back to the head, as the chip's click seeks: one notification again, the tick and AT HEAD together.
  useStore.setState({ seekTo: 3000 });
  expect(heard[2]).toEqual([3000, { kind: 'head' }]);
  off();
  useStore.setState({ seekTo: null, horizon: 0 });
});

test('a seek that starts or lands is read at once, a slider drag included, with its status from the same sample', () => {
  useStore.setState({ curr: at(1000), seekTo: null, seekSince: null, session: null });
  const heard: [number, string | null][] = [];
  const off = clock.subscribe(() => heard.push([clock.read(), clock.status()]));
  // A drag of the slider seeks: the clock shows its target at once, not at the next quarter second.
  // Four thousand ticks past the frame drawn, the status says so from the same sample (10 Hz).
  useStore.setState({ seekTo: 5000, seekSince: performance.now() });
  expect(heard).toEqual([[5000, 'Simulating to T+08:20 · at T+01:40']]);
  // The next sample reads the preview drawn since, with the target unchanged.
  useStore.setState({ curr: at(3000, true) });
  clock.sample();
  expect(heard[1]).toEqual([5000, 'Simulating to T+08:20 · at T+05:00']);
  // Landed: the exact frame drawn, and the seek's answer clears it; the status goes with it at once.
  useStore.setState({ curr: at(5000) });
  useStore.setState({ seekTo: null, seekSince: null });
  expect(heard[heard.length - 1]).toEqual([5000, null]);
  off();
});
