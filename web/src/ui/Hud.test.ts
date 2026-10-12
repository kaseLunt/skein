import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, test } from 'vitest';
import { useStore } from '../state/store';
import { ACTIVITY_CODE, DRONE, DRONE_STRIDE, type Frame, TRACK, TRACK_STRIDE } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { readFigures, selectNextUnheld } from './Hud';
import { newMessageHistory } from './hudMath';

/** A frame at 3,100 whose operator picture holds tracks (2, 1) and (4, 0), neither held. */
function unheldFrame(): Frame {
  const tracks = new Float32Array(2 * TRACK_STRIDE);
  [
    [2, 1],
    [4, 0],
  ].forEach(([origin, seq], i) => {
    tracks[i * TRACK_STRIDE + TRACK.origin] = origin;
    tracks[i * TRACK_STRIDE + TRACK.seq] = seq;
    tracks[i * TRACK_STRIDE + TRACK.slots] = 1;
  });
  const none = new Float32Array(0);
  return { tick: 3100, drones: none, vehicles: none, fleet: none, tracks, links: none, contact: none, radioLinks: none, mesh: none, events: [], stats: { stepMs: 0, ticksStepped: 1, droneMessages: 0, preview: false, at: 0, horizon: 3100 } };
}

describe('a click on the short custody figure', () => {
  beforeEach(() => {
    useStore.setState({ curr: unheldFrame(), prev: null, selection: null, lens: 'picture', viewDrone: null, viewResult: null, drawing: false });
  });

  test('selects the next unheld track, cycling', () => {
    selectNextUnheld();
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 2, seq: 1 });
    selectNextUnheld();
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 4, seq: 0 });
  });

  test('under View as, shows the operator picture, where the track it selects is drawn (M5)', () => {
    useStore.setState({ selection: { kind: 'drone', id: 3 }, lens: 'view', viewDrone: 3 });
    selectNextUnheld();
    const s = useStore.getState();
    expect([s.lens, s.viewDrone, s.selection]).toEqual(['picture', null, { kind: 'track', origin: 2, seq: 1 }]);
  });

  test('in Truth, where the figure counts vehicles, selects nothing', () => {
    useStore.setState({ lens: 'truth' });
    selectNextUnheld();
    expect([useStore.getState().lens, useStore.getState().selection]).toEqual(['truth', null]);
  });
});

test("the fleet bar's counts are the station's: each heard drone's last-heard activity, never the drone layer's truth (U11; M2a Task 5)", () => {
  // Three drones, every one in custody by the drone layer (truth); the station has heard D1 searching and D2 handing over,
  // and never D3, which is in no segment.
  const { Custody, Handover, Search } = ACTIVITY_CODE;
  const drones = new Float32Array(3 * DRONE_STRIDE).map((_, i) => (i % DRONE_STRIDE === DRONE.activity ? Custody : 0));
  const contact = new Float32Array([1, 0, Search, -1, -1, 0, 0, 2, 0, Handover, -1, -1, 2, 0]);
  useStore.setState({ curr: { ...unheldFrame(), drones, contact }, session: { drones: 3, tickHz: 10 } as SessionInfo });
  const f = readFigures(newMessageHistory(), 0);
  expect([f.custody, f.handover, f.search, f.idle]).toEqual([0, 1, 1, 0]);
});

// Task 5 review m-2: one clock, checked without timing. The strip's `T+`, its DTG and the DTG's tooltip take the one
// identifier `useClockTick()` returns, in the same render: a DTG fed by the store's frame tick, its own sampler or any
// other time source names another identifier here and fails, whatever the frames' pace.
test('one clock: the tick useClockTick returns is the one T+, the DTG and its tooltip read (ruling 5; M1.5a C1)', () => {
  const source = readFileSync(new URL('./Hud.tsx', import.meta.url), 'utf8');
  const hud = source.slice(source.indexOf('export function Hud()'));
  const clocks = [...hud.matchAll(/const (\w+) = useClockTick\(\);/g)].map((m) => m[1]);
  expect(clocks).toHaveLength(1);
  const reads = (call: RegExp) => [...hud.matchAll(call)].map((m) => m[1]);
  expect({
    clock: reads(/\bformatClock\((\w+), /g),
    dtg: reads(/\bdtg\(epochMs, (\w+), /g),
    title: reads(/\bdtgTitle\(epochMs, (\w+), /g),
  }).toEqual({ clock: clocks, dtg: clocks, title: clocks });
});
