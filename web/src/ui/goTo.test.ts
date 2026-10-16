import { beforeEach, expect, test, vi } from 'vitest';
import { useStore } from '../state/store';
import { type Frame, TRACK, TRACK_STRIDE } from '../transport/frame';
import { goTo } from './goTo';

vi.mock('../scene/CameraRig', () => ({ flyTo: vi.fn() }));

/** A frame whose operator picture holds these tracks, each by its identity and station number, as `store.test.ts` builds frames. */
function frameWith(rows: { origin: number; seq: number; number: number }[]): Frame {
  const tracks = new Float32Array(rows.length * TRACK_STRIDE);
  rows.forEach((r, i) => {
    tracks[i * TRACK_STRIDE + TRACK.origin] = r.origin;
    tracks[i * TRACK_STRIDE + TRACK.seq] = r.seq;
    tracks[i * TRACK_STRIDE + TRACK.number] = r.number;
    tracks[i * TRACK_STRIDE + TRACK.slots] = 1;
  });
  const none = new Float32Array(0);
  return { tick: 400, drones: none, vehicles: none, fleet: none, tracks, links: none, contact: none, radioLinks: none, mesh: none, events: [], stats: { stepMs: 0, ticksStepped: 1, droneMessages: 0, preview: false, at: 0, horizon: 400 } };
}

beforeEach(() => useStore.setState({ curr: frameWith([{ origin: 12, seq: 3, number: 39 }]), selection: null, lens: 'picture', toast: null }));

test("an entry's Go to selects a track by its station number and centers on it; a number no longer in the picture says so", async () => {
  const { flyTo } = await import('../scene/CameraRig');
  goTo({ kind: 'number', number: 39 });
  expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 12, seq: 3, number: 39 });
  expect(flyTo).toHaveBeenLastCalledWith({ kind: 'selection' });
  goTo({ kind: 'number', number: 41 });
  expect(useStore.getState().toast).toBe('T041 is no longer in the picture');
  goTo({ kind: 'point', e: 1270, n: 645 });
  expect(flyTo).toHaveBeenLastCalledWith({ kind: 'point', e: 1270, n: 645 });
});

test('from View as, every Go to returns to the operator picture first, before it moves the camera or names anything (the Lenses constraint)', async () => {
  const { flyTo } = await import('../scene/CameraRig');
  // A track by its number; a point (a lost track's last measurement), a box (an area order), a guard's drone; a number gone.
  const goes = [
    { kind: 'number', number: 39 },
    { kind: 'point', e: 1270, n: 645 },
    { kind: 'box', e0: 0, n0: 0, e1: 10, n1: 20 },
    { kind: 'drone', id: 4 },
    { kind: 'number', number: 41 },
  ] as const;
  for (const go of goes) {
    useStore.setState({ lens: 'view', viewDrone: 4, selection: { kind: 'drone', id: 4 } });
    // The lens is the operator's by the time the camera is asked to move.
    vi.mocked(flyTo).mockImplementationOnce(() => expect(useStore.getState().lens).toBe('picture'));
    goTo(go);
    expect(useStore.getState().lens, go.kind).toBe('picture');
  }
  // The last, a number no longer in the picture, says so in the operator's names: the lens switched first.
  expect(useStore.getState().toast).toBe('T041 is no longer in the picture');
});
