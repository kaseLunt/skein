import { beforeEach, describe, expect, test } from 'vitest';
import type { Frame } from '../transport/frame';
import type { DroneInfo, DroneViewResult, SimEvent } from '../transport/types';
import { followRenames } from './renames';
import { RATES, applyBranch, useStore } from './store';

const t = (origin: number, seq: number) => ({ origin, seq });

function frame(tick: number, events: SimEvent[] = [], ticksStepped = 1): Frame {
  const none = new Float32Array(0);
  return { tick, drones: none, vehicles: none, fleet: none, tracks: none, links: none, events, stats: { stepMs: 0, ticksStepped, droneMessages: 0 } };
}

const renamed = (tick: number, from: [number, number], to: [number, number]): SimEvent => ({
  tick,
  kind: { TrackRenamed: { old: t(...from), new: t(...to) } },
});

describe('followRenames', () => {
  const events = [renamed(50, [1, 1], [9, 9]), renamed(100, [7, 1], [3, 4]), renamed(100, [3, 4], [2, 0]), renamed(200, [2, 0], [1, 5])];

  test('takes every rename of the identity after `from` up to `to`, same-tick chains included', () => {
    expect(followRenames(events, t(7, 1), 99, 100)).toEqual(t(2, 0));
    expect(followRenames(events, t(7, 1), 0, 300)).toEqual(t(1, 5));
    expect(followRenames(events, t(7, 1), 100, 300)).toEqual(t(7, 1));
    expect(followRenames(events, t(2, 0), 150, 199)).toEqual(t(2, 0));
  });

  test('keeps the identity itself when nothing renamed it', () => {
    const id = t(5, 5);
    expect(followRenames(events, id, 0, 300)).toBe(id);
  });
});

describe('the store', () => {
  beforeEach(() => {
    useStore.setState({ curr: null, prev: null, events: [], selection: null, droneInfo: null, nisSamples: [], nisTick: -1 });
    useStore.setState({ lens: 'picture', viewDrone: null, viewResult: null });
    useStore.setState({ horizon: 0, toast: null, keysOpen: false });
  });

  test('plays at 1×, 2×, 4×, 8× and 16× (spec §7.5), 4× by default', () => {
    expect(RATES).toEqual([10, 20, 40, 80, 160]);
    expect(useStore.getInitialState().rate).toBe(40);
  });

  test('the horizon is the latest tick simulated: a seek back keeps it, a branch sets it to the branch', () => {
    const s = useStore.getState();
    s.receiveFrame(frame(0, [], 0), 0);
    s.receiveFrame(frame(3100), 100);
    expect(useStore.getState().horizon).toBe(3100);
    s.receiveFrame(frame(1000, [], 0), 200);
    expect(useStore.getState().horizon).toBe(3100);
    const kept = [renamed(900, [1, 1], [1, 2])];
    s.resetEvents(kept, 1000);
    expect([useStore.getState().events, useStore.getState().horizon]).toEqual([kept, 1000]);
  });

  test('a frame without new events keeps the event list itself, so the event strip does not redraw', () => {
    const s = useStore.getState();
    s.receiveFrame(frame(10, [renamed(10, [1, 1], [1, 2])]), 0);
    const log = useStore.getState().events;
    s.receiveFrame(frame(11), 100);
    s.receiveFrame(frame(12), 200);
    expect(useStore.getState().events).toBe(log);
    s.receiveFrame(frame(13, [renamed(13, [1, 2], [1, 3])]), 300);
    expect(useStore.getState().events).not.toBe(log);
    expect(useStore.getState().events).toHaveLength(2);
  });

  test('a branch resets the log to it; the notice shows only when simulated ticks past it are discarded', () => {
    const s = useStore.getState();
    s.receiveFrame(frame(0, [], 0), 0);
    s.receiveFrame(frame(3000), 100);
    // An input at the horizon after a seek: the worker resets the log, but nothing was discarded.
    applyBranch([], 3000);
    expect([useStore.getState().toast, useStore.getState().horizon]).toEqual([null, 3000]);
    // Well before the horizon: 1,000 to 3,000 is gone.
    const kept = [renamed(900, [1, 1], [1, 2])];
    applyBranch(kept, 1000);
    expect(useStore.getState().toast).toBe('Timeline branched at 01:40; the earlier future is discarded');
    expect([useStore.getState().events, useStore.getState().horizon]).toEqual([kept, 1000]);
  });

  test('a notice shown again, the same words, counts as a new one (its timer restarts)', () => {
    const s = useStore.getState();
    s.showToast('No event simulated yet');
    const first = useStore.getState().toastSeq;
    s.showToast('No event simulated yet');
    expect(useStore.getState().toastSeq).toBe(first + 1);
  });

  test('a notice shows until cleared; the keys list opens and closes', () => {
    const s = useStore.getState();
    s.showToast('Timeline branched at 05:10; the earlier future is discarded');
    expect(useStore.getState().toast).toBe('Timeline branched at 05:10; the earlier future is discarded');
    s.showToast(null);
    expect(useStore.getState().toast).toBeNull();
    s.setKeysOpen(true);
    expect(useStore.getState().keysOpen).toBe(true);
    s.setKeysOpen(false);
    expect(useStore.getState().keysOpen).toBe(false);
  });

  test('the lens (spec §7.3): the operator picture by default; View as takes the selected drone and is refused without one', () => {
    const s = useStore.getState();
    const lens = () => {
      const { lens: l, viewDrone, viewResult } = useStore.getState();
      return { lens: l, viewDrone, viewResult };
    };
    expect(lens()).toEqual({ lens: 'picture', viewDrone: null, viewResult: null });
    s.setLens('view');
    expect(lens().lens).toBe('picture');
    s.setLens('truth');
    s.select({ kind: 'track', origin: 1, seq: 2 });
    s.setLens('view');
    expect(lens().lens).toBe('truth');

    s.select({ kind: 'drone', id: 7 });
    s.setLens('view');
    expect(lens()).toEqual({ lens: 'view', viewDrone: 7, viewResult: null });
    const view = { view: { id: 7 } } as DroneViewResult;
    s.setViewResult(view);
    // Clearing the selection keeps the drone viewed, and pressing 3 again keeps its knowledge.
    s.select(null);
    s.setLens('view');
    expect(lens()).toEqual({ lens: 'view', viewDrone: 7, viewResult: view });
    // Another drone selected: View as turns to it, its knowledge not yet queried.
    s.select({ kind: 'drone', id: 9 });
    s.setLens('view');
    expect(lens()).toEqual({ lens: 'view', viewDrone: 9, viewResult: null });
    // Leaving View as lets go of the drone and its knowledge.
    s.setViewResult({ view: { id: 9 } } as DroneViewResult);
    s.setLens('picture');
    expect(lens()).toEqual({ lens: 'picture', viewDrone: null, viewResult: null });
  });

  test("a seek drops the viewed drone's knowledge: it belongs to the tick before the seek", () => {
    const s = useStore.getState();
    s.receiveFrame(frame(3100), 0);
    s.select({ kind: 'drone', id: 7 });
    s.setLens('view');
    const view = { view: { id: 7, tick: 3100 } } as DroneViewResult;
    s.setViewResult(view);
    // Playing on keeps it until the next query lands.
    s.receiveFrame(frame(3101), 100);
    expect(useStore.getState().viewResult).toBe(view);
    // A seek frame (no ticks stepped) drops it; the lens and the drone stay.
    s.receiveFrame(frame(1000, [], 0), 200);
    expect([useStore.getState().viewResult, useStore.getState().lens, useStore.getState().viewDrone]).toEqual([null, 'view', 7]);
  });

  test("a selected track follows the station's renames as frames arrive (a merge keeps the ring)", () => {
    const s = useStore.getState();
    s.receiveFrame(frame(290), 0);
    s.select({ kind: 'track', origin: 7, seq: 1 });
    s.receiveFrame(frame(300, [renamed(300, [7, 1], [3, 4])]), 100);
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 3, seq: 4 });
    // Another track's rename leaves it alone.
    s.receiveFrame(frame(310, [renamed(310, [8, 8], [3, 5])]), 200);
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 3, seq: 4 });
  });

  test('a seek forward over logged ticks follows the renames in the log; a seek back keeps the identity', () => {
    const s = useStore.getState();
    s.resetEvents([renamed(300, [7, 1], [3, 4])], 400);
    s.receiveFrame(frame(100, [], 0), 0);
    s.select({ kind: 'track', origin: 7, seq: 1 });
    // The worker re-sends no event it logged before: the jump reads the store's log.
    s.receiveFrame(frame(400, [], 0), 100);
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 3, seq: 4 });
    s.receiveFrame(frame(100, [], 0), 200);
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 3, seq: 4 });
  });

  test('a rename keeps the query and the NIS samples: it is the same track', () => {
    const s = useStore.getState();
    s.receiveFrame(frame(290), 0);
    s.select({ kind: 'track', origin: 7, seq: 1 });
    useStore.setState({ droneInfo: { id: 4 } as DroneInfo, nisSamples: [1.5] });
    s.receiveFrame(frame(300, [renamed(300, [7, 1], [3, 4])]), 100);
    expect(useStore.getState().droneInfo?.id).toBe(4);
    expect(useStore.getState().nisSamples).toEqual([1.5]);
  });

  test('NIS samples: one per new tick for the queried drone, afresh for another drone or a new selection', () => {
    const s = useStore.getState();
    const info = (id: number, nis: number | null) => ({ id, record: { nis } }) as DroneInfo;
    s.receiveFrame(frame(10), 0);
    s.select({ kind: 'drone', id: 4 });
    s.setDroneInfo(info(4, 1.5));
    // A second query at the same tick (paused) adds nothing.
    s.setDroneInfo(info(4, 1.5));
    s.receiveFrame(frame(11), 100);
    s.setDroneInfo(info(4, null));
    s.receiveFrame(frame(12), 200);
    s.setDroneInfo(info(4, 2.25));
    expect(useStore.getState().nisSamples).toEqual([1.5, 2.25]);
    // A seek back starts the trace afresh: it runs forward in simulated time.
    s.receiveFrame(frame(5, [], 0), 250);
    s.setDroneInfo(info(4, 3));
    expect(useStore.getState().nisSamples).toEqual([3]);
    s.setDroneInfo(info(6, 0.5));
    s.receiveFrame(frame(13), 300);
    expect(useStore.getState().nisSamples).toEqual([0.5]);
    s.select({ kind: 'drone', id: 6 });
    expect([useStore.getState().droneInfo, useStore.getState().nisSamples]).toEqual([null, []]);
  });
});
