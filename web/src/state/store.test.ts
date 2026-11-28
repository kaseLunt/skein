import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest';
import { type Imagery, type ImageryHeader, imageryLoader } from '../scene/imagery';
import { drawnChange } from '../scene/pace';
import { decodeStationDrone } from '../transport/decode';
import { type Frame, TRACK, TRACK_STRIDE, radioDue } from '../transport/frame';
import { trackPriorityInput, watchAreaInput } from '../transport/inputs';
import type { DroneInfo, DroneViewResult, OperatorInput, RadioPicture, SessionInfo, SimEvent, SimTransport, StationDroneInfo } from '../transport/types';
import { alertToastText, watchAlertToasts } from '../ui/AlertToast';
import { ordersNow } from '../ui/orders';
import { LAYER_DEFAULTS } from '../ui/layers';
import { MAX_NAMED } from '../ui/timelineMath';
import { usableInfo } from './queryRule';
import { followRenames } from './renames';
import { sameHover } from './selection';
import { RATES, SETTLE_STATUS_MS, SETTLE_STATUS_TICKS, type SkeinState, applyBranch, imageryLoading, runEnded, settleStatus, timelineTick, useStore } from './store';

const t = (origin: number, seq: number) => ({ origin, seq });

const triangle = [
  { e: 1000, n: 1000 },
  { e: 1600, n: 1000 },
  { e: 1600, n: 1600 },
];

/** A transport whose `send` is `send`; nothing else is called. */
const transportWith = (send: (input: OperatorInput) => Promise<number>) => ({ send, setRate: () => {} }) as unknown as SimTransport;

/** A transport that answers each `send` with the next of `answers`: the tick it schedules the input for, or the error it refuses it with. */
const transportScheduling = (answers: (number | Error)[]) => {
  let next = 0;
  return transportWith(() => {
    const answer = answers[next++];
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  });
};

/** A session as the store's tests need one: the run's length and its rate. */
const fakeSession = () => ({ durationTicks: 12_000, tickHz: 10 }) as SessionInfo;

/** A watch area as the draw tool sends one. */
const watchInput = () => watchAreaInput('Junction west', triangle, 1);

/** A frame at `tick`; `horizon` is the worker's, where its timeline has simulated to (the tick by default). */
function frame(tick: number, events: SimEvent[] = [], ticksStepped = 1, preview = false, horizon = tick): Frame {
  const none = new Float32Array(0);
  return { tick, drones: none, vehicles: none, fleet: none, tracks: none, links: none, contact: none, radioLinks: none, mesh: none, events, stats: { stepMs: 0, ticksStepped, droneMessages: 0, preview, at: 0, horizon } };
}

/** The engine's silent station card (`station-drone.json`'s first), as the station's answer about drone `id` for `tick`. */
const stationFixture = (id: number, tick: number): StationDroneInfo => ({
  ...decodeStationDrone((JSON.parse(readFileSync(new URL('../transport/fixtures/station-drone.json', import.meta.url), 'utf8')) as unknown[])[0]),
  id,
  tick,
});

/** A rename at `tick`: `number` the survivor's station number, `retired` the number a merge retired. */
const renamed = (tick: number, from: [number, number], to: [number, number], number = 1, retired: number | null = null): SimEvent => ({
  tick,
  kind: { TrackRenamed: { old: t(...from), new: t(...to), number, retired } },
});

/** A frame at `tick` whose operator picture holds these tracks, each (origin, seq, station number). */
function tracked(tick: number, rows: [number, number, number][], ticksStepped = 1): Frame {
  const tracks = new Float32Array(rows.length * TRACK_STRIDE);
  rows.forEach(([origin, seq, number], i) => {
    tracks[i * TRACK_STRIDE + TRACK.origin] = origin;
    tracks[i * TRACK_STRIDE + TRACK.seq] = seq;
    tracks[i * TRACK_STRIDE + TRACK.number] = number;
  });
  return { ...frame(tick, [], ticksStepped), tracks };
}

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

test('hovers compare by kind and identity, the new kinds included, so a pointer resting on a row asks no frame (E9)', () => {
  expect(sameHover({ kind: 'vehicle', v: 2 }, { kind: 'vehicle', v: 2 })).toBe(true);
  expect(sameHover({ kind: 'vehicle', v: 2 }, { kind: 'vehicle', v: 3 })).toBe(false);
  expect(sameHover({ kind: 'area', i: 0 }, { kind: 'vehicle', v: 0 })).toBe(false);
  expect(sameHover({ kind: 'drone', id: 7 }, { kind: 'drone', id: 7 })).toBe(true);
  expect(sameHover({ kind: 'area', i: 1 }, null)).toBe(false);
  // A selection's kinds as `sameSelection` compares them; an area never equals a ghost of the same number, nor another area.
  expect(sameHover({ kind: 'track', origin: 1, seq: 2 }, { kind: 'track', origin: 1, seq: 2 })).toBe(true);
  expect(sameHover({ kind: 'track', origin: 1, seq: 2 }, { kind: 'track', origin: 1, seq: 3 })).toBe(false);
  expect(sameHover({ kind: 'area', i: 1 }, { kind: 'area', i: 2 })).toBe(false);
  expect(sameHover({ kind: 'vehicle', v: 1 }, { kind: 'drone', id: 1 })).toBe(false);
});

describe('the store', () => {
  beforeEach(() => {
    useStore.setState({ curr: null, prev: null, events: [], selection: null, droneInfo: null, nisSamples: [], nisTick: -1 });
    useStore.setState({ lens: 'picture', viewDrone: null, viewResult: null });
    useStore.setState({ horizon: 0, toast: null, jumpNote: null, keysOpen: false });
    useStore.setState({ transport: null, session: null, pending: [], orders: [], drawing: false, viewMode: 'map' });
    useStore.setState({ landed: null, seekTo: null, seekSince: null, landedFrame: null, acks: new Map() });
  });

  test('plays at 1×, 2×, 4×, 8× and 16× (spec §7.5), 4× by default', () => {
    expect(RATES).toEqual([10, 20, 40, 80, 160]);
    expect(useStore.getInitialState().rate).toBe(40);
  });

  test("the horizon is the latest tick simulated, the worker's: a seek back keeps it, a branch sets it to the branch", () => {
    const s = useStore.getState();
    s.receiveFrame(frame(0, [], 0), 0);
    s.receiveFrame(frame(3100), 100);
    expect(useStore.getState().horizon).toBe(3100);
    s.receiveFrame(frame(1000, [], 0, false, 3100), 200);
    expect(useStore.getState().horizon).toBe(3100);
    const kept = [renamed(900, [1, 1], [1, 2])];
    s.resetEvents(kept, 1000);
    expect([useStore.getState().events, useStore.getState().horizon]).toEqual([kept, 1000]);
  });

  test("the horizon is the worker's: a seek that promoted look-ahead ticks, taken over back within the frame gate, lands behind it (M-1)", () => {
    const s = useStore.getState();
    s.receiveFrame(frame(0, [], 0), 0);
    s.receiveFrame(frame(1000), 100);
    // A fast drag forward restores the look-ahead's snapshot at 3,000, whose ticks join the
    // timeline; its preview is owed, and within 17 ms the drag comes back to 1,500. The owed frame
    // is the landing at 1,500, with the events promoted up to 3,000 and the worker's horizon.
    const promoted = { tick: 2950, kind: { TrackConfirmed: { track: t(4, 2), number: 1 } } };
    s.receiveFrame(frame(1500, [promoted], 0, false, 3000), 200);
    // The strip's band reaches every mark it draws.
    expect(useStore.getState().horizon).toBe(3000);
    // An input at 1,500 is behind the worker's horizon: it branches, and the notice line says so.
    applyBranch([], 1500);
    expect(useStore.getState().jumpNote).toBe('Timeline branched at T+02:30; the earlier future is discarded');
    expect(useStore.getState().horizon).toBe(1500);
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
    expect([useStore.getState().jumpNote, useStore.getState().horizon]).toEqual([null, 3000]);
    // Well before the horizon: 1,000 to 3,000 is gone. The notice line says so (design §4.3), not a notice over the stage.
    const kept = [renamed(900, [1, 1], [1, 2])];
    applyBranch(kept, 1000);
    expect(useStore.getState().jumpNote).toBe('Timeline branched at T+01:40; the earlier future is discarded');
    expect(useStore.getState().toast).toBeNull();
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
    s.showToast('View as needs a selected drone: select one first');
    expect(useStore.getState().toast).toBe('View as needs a selected drone: select one first');
    s.showToast(null);
    expect(useStore.getState().toast).toBeNull();
    s.setKeysOpen(true);
    expect(useStore.getState().keysOpen).toBe(true);
    s.setKeysOpen(false);
    expect(useStore.getState().keysOpen).toBe(false);
  });

  test('coordinates read as MGRS by default; a click on the readout switches every one to latitude and longitude, and back (TR2)', () => {
    expect(useStore.getInitialState().coordFormat).toBe('mgrs');
    useStore.setState({ coordFormat: 'mgrs' });
    useStore.getState().toggleCoordFormat();
    expect(useStore.getState().coordFormat).toBe('latlon');
    useStore.getState().toggleCoordFormat();
    expect(useStore.getState().coordFormat).toBe('mgrs');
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
    // Refused with a notice that says why, not in silence (M11).
    expect(useStore.getState().toast).toBe('View as needs a selected drone: select one first');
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

  test("a seek drops the selected drone's query and its NIS trace: they answer for the tick before the seek", () => {
    const s = useStore.getState();
    s.receiveFrame(frame(3100), 0);
    s.select({ kind: 'drone', id: 7 });
    const info = { id: 7, tick: 3100, record: { nis: 1.5 } } as DroneInfo;
    s.setDroneInfo(info);
    // Playing on keeps it until the next query lands.
    s.receiveFrame(frame(3101), 100);
    expect([useStore.getState().droneInfo, useStore.getState().nisSamples]).toEqual([info, [1.5]]);
    // A seek frame (no ticks stepped) drops both, and counts the seek so the pollers ask again at once.
    const seeks = useStore.getState().seeks;
    s.receiveFrame(frame(1000, [], 0), 200);
    expect([useStore.getState().droneInfo, useStore.getState().nisSamples, useStore.getState().seeks]).toEqual([null, [], seeks + 1]);
    // The query asked again at the tick the seek landed on starts the trace afresh.
    s.setDroneInfo({ id: 7, tick: 1000, record: { nis: 3 } } as DroneInfo);
    expect(useStore.getState().nisSamples).toEqual([3]);
    // An ordinary frame is no seek.
    s.receiveFrame(frame(1001), 300);
    expect(useStore.getState().seeks).toBe(seeks + 1);
  });

  test("a seek's preview drops the drone query without counting as a seek; an answer from mid-settle is not drawn, and the landing frame drops it", () => {
    const s = useStore.getState();
    s.receiveFrame(frame(3100), 0);
    s.select({ kind: 'drone', id: 7 });
    s.setDroneInfo({ id: 7, tick: 3100, record: { nis: 1.5 } } as DroneInfo);
    const seeks = useStore.getState().seeks;
    s.receiveFrame(frame(1000, [], 0, true), 100);
    expect([useStore.getState().droneInfo, useStore.getState().seeks]).toEqual([null, seeks]);
    // Answered while the seek settles, for the tick the engine had reached, past the preview.
    s.setDroneInfo({ id: 7, tick: 1040, record: { nis: 2 } } as DroneInfo);
    expect(usableInfo(useStore.getState().droneInfo, useStore.getState().curr)).toBeNull();
    // The landing frame drops it and counts the seek, so the pollers ask again at once.
    s.receiveFrame(frame(1077, [], 0), 200);
    expect([useStore.getState().droneInfo, useStore.getState().seeks]).toEqual([null, seeks + 1]);
  });

  test("the station card is dropped by a seek frame and a new selection, and an answer again for the same drone and tick draws nothing", () => {
    const s = useStore.getState();
    s.setStationInfo(stationFixture(37, 3600));
    s.receiveFrame(frame(3700, [], 0), 0);
    expect(useStore.getState().stationInfo).toBeNull();
    s.setStationInfo(stationFixture(37, 3700));
    s.select({ kind: 'drone', id: 5 });
    expect(useStore.getState().stationInfo).toBeNull();
    const prev = useStore.getState();
    const next = { ...prev, stationInfo: stationFixture(5, 3700) };
    const again = { ...next, stationInfo: stationFixture(5, 3700) };
    expect(drawnChange(next as SkeinState, prev)).toBe(true);
    expect(drawnChange(again as SkeinState, next as SkeinState)).toBe(false);
  });

  test("a selected track keeps the station number it was selected under (F38) and follows the station's renames by it as frames arrive: a merge keeps the ring, on the survivor; no other track's rename moves it", () => {
    const s = useStore.getState();
    s.receiveFrame(tracked(290, [[7, 1, 20]]), 0);
    s.select({ kind: 'track', origin: 7, seq: 1 });
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 7, seq: 1, number: 20 });
    s.receiveFrame(frame(300, [renamed(300, [7, 1], [3, 4], 20)]), 100);
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 3, seq: 4, number: 20 });
    // Another track's rename leaves it alone, one that takes the identity it held among them: identities are reused,
    // numbers never are (Cut Off seed 1's T014 takes T006's D1·#13).
    s.receiveFrame(frame(310, [renamed(310, [8, 8], [3, 5], 21)]), 200);
    s.receiveFrame(frame(315, [renamed(315, [9, 9], [7, 1], 31)]), 250);
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 3, seq: 4, number: 20 });
    // A merge that retires its number moves it to the survivor's number and identity.
    s.receiveFrame(frame(320, [renamed(320, [3, 4], [2, 2], 12, 20)]), 300);
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 2, seq: 2, number: 12 });
  });

  test("a track selection pins the number its identity holds at the tick shown, in the frame or else by the log, or none: under View as, or for an identity that never held one (F38; design §5)", () => {
    const s = useStore.getState();
    s.resetEvents([{ tick: 50, kind: { TrackConfirmed: { track: t(5, 5), number: 41 } } }], 400);
    s.receiveFrame(tracked(400, [[7, 1, 20]]), 0);
    // In the frame; dropped since, by the number the log gave it; a number the caller gives stands.
    s.select({ kind: 'track', origin: 7, seq: 1 });
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 7, seq: 1, number: 20 });
    s.select({ kind: 'track', origin: 5, seq: 5 });
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 5, seq: 5, number: 41 });
    s.select({ kind: 'track', origin: 7, seq: 1, number: 39 });
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 7, seq: 1, number: 39 });
    // Numberless: an identity the station never numbered, and anything selected under View as.
    s.select({ kind: 'track', origin: 12, seq: 3 });
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 12, seq: 3 });
    useStore.setState({ lens: 'view', viewDrone: 7 });
    s.select({ kind: 'track', origin: 7, seq: 1 });
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 7, seq: 1 });
    useStore.setState({ lens: 'picture', viewDrone: null });
  });

  test("the operator's selections are counted, a clear among them; a rename that moves the selection is none (R10, M10)", () => {
    const s = useStore.getState();
    s.receiveFrame(tracked(290, [[7, 1, 20]]), 0);
    const before = useStore.getState().selectSeq;
    s.select({ kind: 'track', origin: 7, seq: 1 });
    expect(useStore.getState().selectSeq).toBe(before + 1);
    // The off-screen chevron flies to a new selection out of sight once: a rename gives it a new object, not a new count.
    s.receiveFrame(frame(300, [renamed(300, [7, 1], [3, 4], 20)]), 100);
    expect([useStore.getState().selection, useStore.getState().selectSeq]).toEqual([{ kind: 'track', origin: 3, seq: 4, number: 20 }, before + 1]);
    s.select(null);
    expect(useStore.getState().selectSeq).toBe(before + 2);
  });

  test('a seek forward over logged ticks follows the renames in the log by the station number; a seek back keeps the number, never jumping the selection', () => {
    const s = useStore.getState();
    s.resetEvents([renamed(300, [7, 1], [3, 4], 20)], 400);
    s.receiveFrame(tracked(100, [[7, 1, 20]], 0), 0);
    s.select({ kind: 'track', origin: 7, seq: 1 });
    // The worker re-sends no event it logged before: the jump reads the store's log.
    s.receiveFrame(frame(400, [], 0), 100);
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 3, seq: 4, number: 20 });
    // Back at 100 the selection is unmoved: its readers find number 20 there, under D7·#1 (`showsTrack`).
    s.receiveFrame(frame(100, [], 0), 200);
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 3, seq: 4, number: 20 });
  });

  test("a seek's preview follows no rename: a seek back that shows an earlier snapshot first keeps the number, and a merge it passes is followed only once it lands", () => {
    const s = useStore.getState();
    s.resetEvents([renamed(1050, [7, 1], [3, 4], 20)], 5000);
    s.receiveFrame(tracked(5000, [[7, 1, 20]], 0), 0);
    s.select({ kind: 'track', origin: 7, seq: 1 });
    // Back to 1,077: the snapshot at 1,000 shows first, then the exact tick. Straight from 5,000
    // to 1,077 is a seek back, which keeps the number, whatever the preview passed through.
    s.receiveFrame(frame(1000, [], 0, true), 100);
    s.receiveFrame(frame(1077, [], 0), 200);
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 7, seq: 1, number: 20 });
    // Forward again from 1,077 over the rename at 1,050? No: 1,050 is before 1,077. On to 2,000 past a later rename and a
    // merge that retires the number, through a preview at 1,900: followed, from where the last seek landed.
    s.resetEvents([renamed(1050, [7, 1], [3, 4], 20), renamed(1500, [7, 1], [2, 2], 20), renamed(1800, [2, 2], [4, 4], 12, 20)], 5000);
    s.receiveFrame(frame(1900, [], 0, true), 300);
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 7, seq: 1, number: 20 });
    s.receiveFrame(frame(2000, [], 0), 400);
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 4, seq: 4, number: 12 });
    // Back to 1,700, before the merge: followed forward, never undone backward, so it stays T012 and never reverts to T020.
    s.receiveFrame(frame(1700, [], 0), 500);
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 4, seq: 4, number: 12 });
  });

  test('a numberless selection (a drone\'s own track) follows its identity through the renames, as every selection did before numbers', () => {
    const s = useStore.getState();
    s.resetEvents([renamed(1500, [7, 1], [2, 2])], 5000);
    s.receiveFrame(frame(1000, [], 0), 0);
    s.select({ kind: 'track', origin: 7, seq: 1 });
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 7, seq: 1 });
    s.receiveFrame(frame(2000, [], 0), 100);
    expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 2, seq: 2 });
  });

  test('while a seek settles the timeline shows its target, not the snapshot it shows first', async () => {
    const lands: (() => void)[] = [];
    const transport = { seek: () => new Promise<void>((resolve) => lands.push(resolve)) } as unknown as SimTransport;
    useStore.setState({ transport, seekTo: null });
    const s = useStore.getState();
    s.receiveFrame(frame(5000), 0);
    const seeking = s.seek(1077);
    s.receiveFrame(frame(1000, [], 0, true), 100);
    expect([useStore.getState().seekTo, timelineTick(useStore.getState())]).toEqual([1077, 1077]);
    // A later seek takes over: the earlier one's landing leaves the later target in place.
    const later = s.seek(3000);
    lands[0]();
    await seeking;
    expect(timelineTick(useStore.getState())).toBe(3000);
    lands[1]();
    await later;
    s.receiveFrame(frame(3000, [], 0), 200);
    expect([useStore.getState().seekTo, timelineTick(useStore.getState())]).toEqual([null, 3000]);
  });

  test(`a settle says where it is once it has run ${SETTLE_STATUS_MS} ms, or at once more than ${SETTLE_STATUS_TICKS} ticks short of its target, until it lands`, async () => {
    const lands: (() => void)[] = [];
    const transport = { seek: () => new Promise<void>((resolve) => lands.push(resolve)) } as unknown as SimTransport;
    const session = { durationTicks: 12000, tickHz: 10 } as SessionInfo;
    useStore.setState({ transport, session });
    const s = useStore.getState();
    const status = (now: number) => settleStatus(useStore.getState(), now);
    // The clock the store stamps a seek with, held on whole ms: `since + 250 - since` is 250 exactly.
    const clock = vi.spyOn(performance, 'now').mockReturnValue(5000);
    onTestFinished(() => clock.mockRestore());
    s.receiveFrame(frame(1000), 0);

    // Within reach of the frame drawn: nothing at once, the status once the settle has run long enough.
    const near = s.seek(1000 + SETTLE_STATUS_TICKS);
    const since = useStore.getState().seekSince!;
    expect(since).toBe(5000);
    expect(status(since)).toBeNull();
    expect(status(since + SETTLE_STATUS_MS - 1)).toBeNull();
    expect(status(since + SETTLE_STATUS_MS)).toBe('Simulating to T+02:30 · at T+01:40');
    // A progress frame on the way: the status follows the frame drawn.
    s.receiveFrame(frame(1300, [], 0, true), 100);
    expect(status(since + SETTLE_STATUS_MS)).toBe('Simulating to T+02:30 · at T+02:10');
    // The exact frame: landed, and the status goes, before the worker's answer and after it.
    s.receiveFrame(frame(1000 + SETTLE_STATUS_TICKS, [], 0), 200);
    expect(status(since + SETTLE_STATUS_MS)).toBeNull();
    lands[0]();
    await near;
    expect([useStore.getState().seekTo, useStore.getState().seekSince, status(since + SETTLE_STATUS_MS)]).toEqual([null, null, null]);

    // Far: at once. Past the end, the target shown is the run's last tick.
    clock.mockReturnValue(6000);
    const far = s.seek(10 * session.durationTicks);
    const start = useStore.getState().seekSince!;
    expect(start).toBe(6000);
    expect(status(start)).toBe('Simulating to T+20:00 · at T+02:30');
    // A later seek takes it over: the settle has run since the first.
    clock.mockReturnValue(6100);
    const again = s.seek(11990);
    expect([useStore.getState().seekTo, useStore.getState().seekSince]).toEqual([11990, start]);
    // A progress frame within reach of the target: the status waits for the time again.
    s.receiveFrame(frame(11990 - SETTLE_STATUS_TICKS, [], 0, true), 300);
    expect(status(start)).toBeNull();
    expect(status(start + SETTLE_STATUS_MS)).toBe('Simulating to T+19:59 · at T+19:09');
    s.receiveFrame(frame(11990, [], 0), 400);
    lands[1]();
    lands[2]();
    await Promise.all([far, again]);
    expect([useStore.getState().seekTo, status(start + SETTLE_STATUS_MS)]).toEqual([null, null]);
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

  test('an operator input is pending from its send until the event log shows the station applied it (spec §2)', async () => {
    const s = useStore.getState();
    s.receiveFrame(frame(3100, [], 0), 0);
    const send = vi.fn(() => Promise.resolve(3101));
    useStore.setState({ transport: transportWith(send) });
    const input = watchAreaInput('Junction west', triangle, 1);
    const sent = s.sendInput(input);
    // Shown at once, before the worker has answered with its tick; it remembers the tick shown when sent.
    expect(useStore.getState().pending).toMatchObject([{ sent: 3100, tick: null, input }]);
    await sent;
    expect(send).toHaveBeenCalledWith(input);
    expect(useStore.getState().pending).toMatchObject([{ tick: 3101, input }]);
    // Paused, nothing is applied: it keeps waiting at the ground station.
    s.receiveFrame(frame(3100, [], 0), 100);
    // Another input applied at its tick is not this one.
    s.receiveFrame(frame(3101, [{ tick: 3101, kind: { OperatorInput: trackPriorityInput({ origin: 2, seq: 3 }, true) } }]), 200);
    expect(useStore.getState().pending).toHaveLength(1);
    // Its own event, decoded from the engine's log: applied.
    const echoed = JSON.parse(JSON.stringify(input)) as OperatorInput;
    s.receiveFrame(frame(3102, [{ tick: 3101, kind: { OperatorInput: echoed } }]), 300);
    expect(useStore.getState().pending).toEqual([]);
    expect(useStore.getState().toast).toBeNull();
  });

  test("an input the engine refuses shows the engine's reason, in the operator's words, and is no longer pending", async () => {
    const s = useStore.getState();
    const reason = 'AddWatchArea.polygon needs at least 3 vertices, found 2';
    useStore.setState({ transport: transportWith(() => Promise.reject(new Error(reason))) });
    const sent = s.sendInput(watchAreaInput('Line', triangle.slice(0, 2), 2));
    expect(useStore.getState().pending).toHaveLength(1);
    await sent;
    expect(useStore.getState().pending).toEqual([]);
    // The form's parts, not the input's fields (#10).
    expect(useStore.getState().toast).toBe('Watch area refused: the outline needs at least 3 points, found 2');
    useStore.setState({ transport: transportWith(() => Promise.reject(new Error('no simulation is loaded'))) });
    await s.sendInput(trackPriorityInput({ origin: 2, seq: 3 }, true));
    expect(useStore.getState().toast).toBe('High priority refused: no simulation is loaded');
  });

  test('a refused priority names its track as the operator does: the station number the log gave it, or its own identity (F38)', async () => {
    const s = useStore.getState();
    const reason = 'invalid operator input: SetTrackPriority.track T2.3 is not in the operator picture; it may have been renamed or dropped';
    useStore.setState({ transport: transportWith(() => Promise.reject(new Error(reason))), events: [], curr: frame(3100, []) });
    await s.sendInput(trackPriorityInput({ origin: 2, seq: 3 }, true));
    expect(useStore.getState().toast).toBe('High priority refused: D2·#3 is not in the operator picture; it may have been renamed or dropped');
    useStore.setState({ events: [{ tick: 3000, kind: { TrackConfirmed: { track: { origin: 2, seq: 3 }, number: 39 } } }] });
    await s.sendInput(trackPriorityInput({ origin: 2, seq: 3 }, true));
    expect(useStore.getState().toast).toBe('High priority refused: T039 is not in the operator picture; it may have been renamed or dropped');
  });

  test('a branch discards the pending inputs it discards from the timeline; one not yet scheduled stays', async () => {
    const s = useStore.getState();
    useStore.setState({ transport: transportWith(() => Promise.resolve(3101)) });
    await s.sendInput(trackPriorityInput({ origin: 2, seq: 3 }, true));
    let answer: (tick: number) => void = () => {};
    useStore.setState({ transport: transportWith(() => new Promise<number>((resolve) => (answer = resolve))) });
    const second = s.sendInput(trackPriorityInput({ origin: 2, seq: 4 }, true));
    // The seek back to 1,000 and the second input: the worker branches before it answers.
    s.resetEvents([], 1000);
    expect(useStore.getState().pending.map((p) => p.tick)).toEqual([null]);
    answer(1001);
    await second;
    expect(useStore.getState().pending.map((p) => p.tick)).toEqual([1001]);
  });

  test('every input sent is an order: scheduled, refused with its words, and dropped by a branch before its tick (C12)', async () => {
    useStore.getState().setSession(transportScheduling([501, new Error('invalid operator input: area outside the tile')]), fakeSession());
    await useStore.getState().sendInput(watchInput());
    await useStore.getState().sendInput(watchInput());
    expect(useStore.getState().orders.map((o) => [o.tick, o.refused !== null])).toEqual([
      [501, false],
      [null, true],
    ]);
    // An order's id is its pending entry's (`pendingSeq + 1`), which no session resets: read relative to the first.
    const [first, second] = useStore.getState().orders.map((o) => o.id);
    expect(second).toBe(first + 1);
    useStore.getState().resetEvents([], 400);
    expect(useStore.getState().orders.map((o) => o.id)).toEqual([second]);
  });

  test("an order keeps what it was: the tick shown when sent, the input, and the engine's reason as the engine gave it, worded only when read (C12; the Lenses constraint)", async () => {
    const s = useStore.getState();
    s.receiveFrame(frame(3100, [], 0), 0);
    const reason = 'invalid operator input: SetTrackPriority.track T2.3 is not in the operator picture; it may have been renamed or dropped';
    useStore.setState({ transport: transportScheduling([3101, new Error(reason)]), events: [{ tick: 3000, kind: { TrackConfirmed: { track: t(2, 3), number: 39 } } }] });
    const input = trackPriorityInput(t(2, 3), true);
    const sent = s.sendInput(watchInput());
    // Recorded at the send, before the worker answers, beside its pending entry and with its id.
    expect(useStore.getState().orders).toEqual([{ id: useStore.getState().pending[0].id, input: watchInput(), sent: 3100, tick: null, refused: null }]);
    await sent;
    await s.sendInput(input);
    // The reason unworded: the card words it in the lens it is read in (a refusal made in the picture would read T039 under View as).
    expect(useStore.getState().orders.map((o) => [o.input, o.sent, o.tick, o.refused])).toEqual([
      [watchInput(), 3100, 3101, null],
      [input, 3100, null, reason],
    ]);
    // The toast still says it at once, as before (`refusalText`, named as the lens names the track).
    expect(useStore.getState().toast).toBe('High priority refused: T039 is not in the operator picture; it may have been renamed or dropped');
    // A non-Error reason is kept as its text.
    useStore.setState({ transport: transportWith(() => Promise.reject('no simulation is loaded')) });
    await s.sendInput(watchInput());
    expect(useStore.getState().orders.at(-1)?.refused).toBe('no simulation is loaded');
    // A new session starts with none, and its first order's id still follows the last: an old answer finds nothing.
    const last = useStore.getState().orders.at(-1)!.id;
    let answer: (tick: number) => void = () => {};
    useStore.setState({ transport: transportWith(() => new Promise<number>((resolve) => (answer = resolve))) });
    const late = s.sendInput(watchInput());
    s.setSession(transportScheduling([7]), fakeSession());
    expect(useStore.getState().orders).toEqual([]);
    answer(3200);
    await late;
    expect(useStore.getState().orders).toEqual([]);
    await useStore.getState().sendInput(watchInput());
    expect(useStore.getState().orders.map((o) => [o.id, o.tick])).toEqual([[last + 2, 7]]);
  });

  test('a branch says how many orders it discards: those scheduled after it, never one refused before it or one not yet scheduled (C12; notes §4.1)', async () => {
    const s = useStore.getState();
    s.receiveFrame(frame(0, [], 0), 0);
    s.receiveFrame(frame(300), 100);
    // Refused at 300, before every branch below.
    useStore.setState({ transport: transportScheduling([new Error('AddWatchArea.polygon needs at least 3 vertices, found 2'), 2001, 2501, 1001, 1000]), session: fakeSession() });
    await s.sendInput(watchInput());
    s.receiveFrame(frame(3000), 200);
    for (let i = 0; i < 4; i++) await s.sendInput(watchInput());
    // One more on its way: the worker branches before it answers.
    useStore.setState({ transport: transportWith(() => new Promise<number>(() => {})) });
    void s.sendInput(watchInput());
    applyBranch([], 1500);
    expect(useStore.getState().jumpNote).toBe('Timeline branched at T+02:30; the earlier future is discarded, with 2 orders');
    expect(useStore.getState().orders.map((o) => o.tick)).toEqual([null, 1001, 1000, null]);
    // One, said as one. An order scheduled for the branch's own tick stays: the branch keeps that tick's events (as pending).
    applyBranch([], 1000);
    expect(useStore.getState().jumpNote).toBe('Timeline branched at T+01:40; the earlier future is discarded, with 1 order');
    expect([useStore.getState().orders.map((o) => o.tick), useStore.getState().pending.map((p) => p.tick)]).toEqual([
      [null, 1000, null],
      [1000, null],
    ]);
    applyBranch([], 500);
    expect(useStore.getState().jumpNote).toBe('Timeline branched at T+00:50; the earlier future is discarded, with 1 order');
    // None: the notice says nothing of orders.
    applyBranch([], 400);
    expect(useStore.getState().jumpNote).toBe('Timeline branched at T+00:40; the earlier future is discarded');
    expect(useStore.getState().orders.map((o) => o.tick)).toEqual([null, null]);
  });

  test('a branch discards the refusals sent after it with the rest of that future, and counts them; one refused at the branch stays; with no branch a refusal sent after the tick shown reads AHEAD (Task 9 review m-1)', async () => {
    const s = useStore.getState();
    useStore.setState({ session: fakeSession() });
    s.receiveFrame(frame(0, [], 0), 0);
    s.receiveFrame(frame(12_000), 100);
    useStore.setState({ transport: transportScheduling([new Error('the run ends at tick 12000; an input for tick 12001 would never be applied')]) });
    await s.sendInput(trackPriorityInput(t(1, 1), true));
    // A seek back to 1,000 branches nothing: the refusal is in the timeline still, after the tick shown.
    s.receiveFrame(frame(1000, [], 0, false, 12_000), 200);
    expect(ordersNow(useStore.getState()).cards.map((c) => [c.state, c.ahead])).toEqual([['refused', true]]);
    // A refusal at 1,000, then an area sent there branches at 1,000 (the worker posts the reset before it answers).
    useStore.setState({ transport: transportScheduling([new Error('AddWatchArea.polygon needs at least 3 vertices, found 2'), 1001]) });
    await s.sendInput(watchAreaInput('Line', triangle.slice(0, 2), 2));
    const branching = s.sendInput(watchInput());
    applyBranch([], 1000);
    await branching;
    expect(useStore.getState().jumpNote).toBe('Timeline branched at T+01:40; the earlier future is discarded, with 1 order');
    // The run-end refusal went with the future it was made in; the one at 1,000 is in the timeline kept.
    expect(useStore.getState().orders.map((o) => [o.sent, o.refused !== null, o.tick])).toEqual([
      [1000, true, null],
      [1000, false, 1001],
    ]);
  });

  test('a branch counts an order the station applied in the future it discards: played past, sought back and sent again (Task 9 review M6)', async () => {
    const s = useStore.getState();
    useStore.setState({ session: fakeSession() });
    s.receiveFrame(frame(3100, [], 0), 0);
    useStore.setState({ transport: transportScheduling([3101]) });
    await s.sendInput(watchInput());
    // Applied: its pending entry clears, its order stays.
    const echoed = JSON.parse(JSON.stringify(watchInput())) as OperatorInput;
    s.receiveFrame(frame(3101, [{ tick: 3101, kind: { OperatorInput: echoed } }]), 100);
    expect([useStore.getState().pending, useStore.getState().orders.map((o) => o.tick)]).toEqual([[], [3101]]);
    s.receiveFrame(frame(1000, [], 0, false, 3101), 200);
    applyBranch([], 1000);
    expect(useStore.getState().jumpNote).toBe('Timeline branched at T+01:40; the earlier future is discarded, with 1 order');
    expect(useStore.getState().orders).toEqual([]);
  });

  test('drawing a watch area switches to the map; a new session drops the drawing and the pending inputs', async () => {
    const s = useStore.getState();
    s.setViewMode('3d');
    s.setDrawing(true);
    expect([useStore.getState().drawing, useStore.getState().viewMode]).toEqual([true, 'map']);
    s.setDrawing(false);
    // From View as, drawing returns to the operator picture, where the pending area shows (M5);
    // Truth draws the operator's areas too, and stays.
    s.select({ kind: 'drone', id: 7 });
    s.setLens('view');
    s.setDrawing(true);
    expect([useStore.getState().lens, useStore.getState().viewDrone]).toEqual(['picture', null]);
    s.setDrawing(false);
    s.setLens('truth');
    s.setDrawing(true);
    expect(useStore.getState().lens).toBe('truth');
    s.setDrawing(false);
    expect([useStore.getState().drawing, useStore.getState().viewMode]).toEqual([false, 'map']);
    useStore.setState({ transport: transportWith(() => Promise.resolve(11)) });
    await s.sendInput(trackPriorityInput({ origin: 2, seq: 3 }, true));
    s.setDrawing(true);
    s.setSession(transportWith(() => Promise.resolve(1)), {} as SessionInfo);
    expect([useStore.getState().drawing, useStore.getState().pending]).toEqual([false, []]);
  });

  test('View as is refused while a watch area is being drawn: the outline would vanish from the stage (M12)', () => {
    const s = useStore.getState();
    s.select({ kind: 'drone', id: 7 });
    s.setDrawing(true);
    s.setLens('view');
    const t = useStore.getState();
    expect([t.lens, t.viewDrone, t.drawing]).toEqual(['picture', null, true]);
    expect(t.toast).toBe('View as is off while drawing a watch area: place it or press Esc first');
    // Truth draws the operator's areas too: allowed, and drawing goes on.
    s.setLens('truth');
    expect([useStore.getState().lens, useStore.getState().drawing]).toEqual(['truth', true]);
    s.setDrawing(false);
    s.setLens('view');
    expect(useStore.getState().lens).toBe('view');
  });

  test("at the run's last tick drawing a watch area is refused at once: nothing drawn now could be applied (M11)", () => {
    const s = useStore.getState();
    useStore.setState({ session: { durationTicks: 12000, tickHz: 10 } as SessionInfo });
    s.receiveFrame(frame(11999), 0);
    expect(runEnded(useStore.getState())).toBe(false);
    s.setDrawing(true);
    expect(useStore.getState().drawing).toBe(true);
    s.setDrawing(false);
    s.receiveFrame(frame(12000), 100);
    expect(runEnded(useStore.getState())).toBe(true);
    s.setDrawing(true);
    expect(useStore.getState().drawing).toBe(false);
    // In the operator's words: no tick, not even the clock (#10).
    expect(useStore.getState().toast).toBe('Watch area refused: the run has ended, so nothing more can be applied');
  });

  test('a drawing under way when the run reaches its end stops at once and says why, not after it is placed (#10)', () => {
    const s = useStore.getState();
    useStore.setState({ session: { durationTicks: 12000, tickHz: 10 } as SessionInfo, toast: null });
    s.receiveFrame(frame(11990), 0);
    s.setDrawing(true);
    // Playing on, short of the end: the drawing goes on.
    s.receiveFrame(frame(11999), 100);
    expect([useStore.getState().drawing, useStore.getState().toast]).toEqual([true, null]);
    // The run's last tick: nothing drawn now could be applied.
    s.receiveFrame(frame(12000), 200);
    expect([useStore.getState().drawing, useStore.getState().toast]).toEqual([false, 'Watch area refused: the run has ended, so nothing more can be applied']);
  });

  test('NIS samples: one per new tick for the queried drone, afresh for another drone or a new selection', () => {
    const s = useStore.getState();
    const info = (id: number, tick: number, nis: number | null) => ({ id, tick, record: { nis } }) as DroneInfo;
    s.receiveFrame(frame(10), 0);
    s.select({ kind: 'drone', id: 4 });
    s.setDroneInfo(info(4, 10, 1.5));
    // A second query at the same tick (paused) adds nothing.
    s.setDroneInfo(info(4, 10, 1.5));
    s.receiveFrame(frame(11), 100);
    s.setDroneInfo(info(4, 11, null));
    s.receiveFrame(frame(12), 200);
    s.setDroneInfo(info(4, 12, 2.25));
    expect(useStore.getState().nisSamples).toEqual([1.5, 2.25]);
    // An answer for a tick the view has not reached (asked before a seek back) adds nothing.
    s.setDroneInfo(info(4, 40, 9));
    expect(useStore.getState().nisSamples).toEqual([1.5, 2.25]);
    // A seek back starts the trace afresh: it runs forward in simulated time.
    s.receiveFrame(frame(5, [], 0), 250);
    s.setDroneInfo(info(4, 5, 3));
    expect(useStore.getState().nisSamples).toEqual([3]);
    s.setDroneInfo(info(6, 5, 0.5));
    s.receiveFrame(frame(13), 300);
    expect(useStore.getState().nisSamples).toEqual([0.5]);
    s.select({ kind: 'drone', id: 6 });
    expect([useStore.getState().droneInfo, useStore.getState().nisSamples]).toEqual([null, []]);
  });

  test('acknowledgments survive seeks; a branch clears those annunciated after it, by the tick each key names; acknowledging twice changes nothing (notes §3.2)', () => {
    onTestFinished(() => useStore.setState({ transport: null, session: null, epochMs: 0, events: [], horizon: 0 }));
    const s = useStore.getState();
    // Each key names the annunciation it acknowledges, and the store keeps that tick for a branch's rule.
    s.ackAlert('lost:41:400@400');
    s.ackAlert('custody:39:100@200');
    expect([...useStore.getState().acks]).toEqual([
      ['lost:41:400@400', 400],
      ['custody:39:100@200', 200],
    ]);
    const once = useStore.getState().acks;
    s.ackAlert('lost:41:400@400');
    expect(useStore.getState().acks).toBe(once);
    // A seek, its preview and the frame it lands on keep them all: an acknowledgment holds across the seek.
    void s.seek(100);
    s.receiveFrame(frame(300, [], 0, true), 1);
    s.receiveFrame(frame(100, [], 0, false), 2);
    expect([...useStore.getState().acks.keys()]).toEqual(['lost:41:400@400', 'custody:39:100@200']);
    s.resetEvents([], 300);
    expect([...useStore.getState().acks.keys()]).toEqual(['custody:39:100@200']);
    // A branch at an annunciation's own tick keeps it, the same event in every future; one that removes none keeps the map
    // itself, so it draws nothing for it; a new session starts with none (review m-2).
    const kept = useStore.getState().acks;
    s.resetEvents([], 200);
    expect(useStore.getState().acks).toBe(kept);
    // A branch one tick before it drops it, the only one after the branch (re-review m-5).
    s.resetEvents([], 199);
    expect([...useStore.getState().acks.keys()]).toEqual([]);
    s.ackAlert('custody:39:100@200');
    s.setSession({ setRate: () => {}, seek: () => Promise.resolve() } as unknown as SimTransport, { durationTicks: 12_000, tickHz: 10 } as SessionInfo, 0);
    expect(useStore.getState().acks.size).toBe(0);
  });

  test('the landed frame is the latest frame that was no preview: a seek’s previews leave it; a new session drops it', () => {
    onTestFinished(() => useStore.setState({ transport: null, session: null, epochMs: 0, events: [], horizon: 0 }));
    const s = useStore.getState();
    s.receiveFrame(frame(500, [], 1, false), 1);
    s.receiveFrame(frame(900, [], 0, true), 2);
    expect(useStore.getState().landedFrame?.tick).toBe(500);
    s.receiveFrame(frame(900, [], 0, false), 3);
    expect(useStore.getState().landedFrame?.tick).toBe(900);
    s.setSession({ setRate: () => {}, seek: () => Promise.resolve() } as unknown as SimTransport, { durationTicks: 12_000, tickHz: 10 } as SessionInfo, 0);
    expect(useStore.getState().landedFrame).toBeNull();
  });
});

test('the trail layer is kept until a frame brings another; a new session drops it (build notes §2.3)', () => {
  const layer = (tick: number) => ({ tick, rows: 0, data: new Float32Array(0) });
  const s = useStore.getState();
  s.receiveFrame({ ...frame(100), trail: layer(100) }, 0);
  s.receiveFrame(frame(103), 16);
  expect(useStore.getState().trails?.tick).toBe(100);
  s.receiveFrame({ ...frame(110), trail: layer(110) }, 32);
  expect(useStore.getState().trails?.tick).toBe(110);
  s.setSession({ setRate: () => {} } as unknown as SimTransport, {} as SessionInfo);
  expect(useStore.getState().trails).toBeNull();
});

/**
 * The worker's side of the radio picture, as `postFrame` takes it: a frame at `tick` gets a picture decoded afresh when
 * `radioDue` names it, else none. `decoded` is the picture it last decoded; `start` is a new session's.
 */
function radioWorker() {
  let last: number | null = null;
  const w = {
    decoded: null as RadioPicture | null,
    start: () => {
      last = null;
    },
    frame: (tick: number, ticksStepped: number, preview = false): Frame => {
      if (!radioDue(last, tick, ticksStepped, 10)) return frame(tick, [], ticksStepped, preview);
      last = tick;
      w.decoded = { tick, grid: { cols: 2, rows: 2, cell_m: 500 }, raised: [tick % 4], nodes: [], links: [] };
      return { ...frame(tick, [], ticksStepped, preview), radio: w.decoded };
    },
  };
  return w;
}

test('each frame the store holds shows the radio picture the worker last decoded at or before it, one object per picture, through playback, a seek back and forward, and a new session (M2b review)', () => {
  onTestFinished(() => useStore.setState({ curr: null, prev: null, landedFrame: null, landed: null }));
  useStore.setState({ curr: null, prev: null, landedFrame: null, landed: null });
  const s = useStore.getState();
  const w = radioWorker();
  let now = 0;
  /** The store takes the frame; it and the landed frame (when not a preview) hold what the worker last decoded. */
  const shown = (f: Frame) => {
    s.receiveFrame(f, (now += 16));
    const st = useStore.getState();
    expect(st.curr!.radio, `tick ${f.tick}`).toBe(w.decoded);
    if (!f.stats.preview) expect(st.landedFrame!.radio, `landed at ${f.tick}`).toBe(w.decoded);
    return st.curr!.radio;
  };
  // The start, then a tick a frame: one picture a second, every frame of the second sharing it.
  const start = shown(w.frame(0, 0));
  for (let tick = 1; tick <= 9; tick++) expect(shown(w.frame(tick, 1))).toBe(start);
  const second = shown(w.frame(10, 1));
  expect(second).not.toBe(start);
  for (let tick = 11; tick <= 25; tick++) shown(w.frame(tick, 1));
  const before = useStore.getState().curr!.radio;
  // A seek back to 7: its preview from the snapshot at 0, its progress at 5 and its landing, each its own picture; the
  // playback after it shares the landing's, within its second, and never one from before the seek.
  const seekFrames = [shown(w.frame(0, 0, true)), shown(w.frame(5, 0, true)), shown(w.frame(7, 0))];
  expect(seekFrames).not.toContain(before);
  for (let tick = 8; tick <= 9; tick++) expect(shown(w.frame(tick, 1))).toBe(seekFrames[2]);
  expect(shown(w.frame(10, 1))).not.toBe(seekFrames[2]);
  // A seek forward past the horizon, its preview from a look-ahead snapshot at 300 and its landing at 304, then two
  // frames stepping several ticks, the second into a new second.
  shown(w.frame(300, 0, true));
  const landed = shown(w.frame(304, 0));
  expect(shown(w.frame(307, 3))).toBe(landed);
  expect(shown(w.frame(312, 5))).not.toBe(landed);
  // A new session: its start frame holds the new worker's picture, never the last session's.
  const last = useStore.getState().curr!.radio;
  s.setSession({ setRate: () => {} } as unknown as SimTransport, {} as SessionInfo);
  w.start();
  expect(shown(w.frame(0, 0))).not.toBe(last);
  expect(shown(w.frame(1, 1))).toBe(w.decoded);
});

test('the radio picture is never kept across a start or seek frame: one sent without a picture holds none, and so do the frames after it (M2b review)', () => {
  onTestFinished(() => useStore.setState({ curr: null, prev: null, landedFrame: null, landed: null }));
  useStore.setState({ curr: null, prev: null, landedFrame: null, landed: null });
  const s = useStore.getState();
  const old: RadioPicture = { tick: 4200, grid: { cols: 2, rows: 2, cell_m: 500 }, raised: [1], nodes: [], links: [] };
  s.receiveFrame({ ...frame(4200, [], 0), radio: old }, 0);
  s.receiveFrame(frame(4201), 16);
  expect(useStore.getState().curr!.radio).toBe(old);
  // A seek's preview, then its landing, sent bare (the worker sends each its own): neither, nor the playback after, holds the old one.
  for (const [f, at] of [[frame(700, [], 0, true), 32], [frame(705, [], 0), 48], [frame(706), 64]] as const) {
    s.receiveFrame(f, at);
    expect([useStore.getState().curr!.tick, useStore.getState().curr!.radio]).toEqual([f.tick, undefined]);
  }
  // The same across a new session's start frame.
  s.receiveFrame({ ...frame(707), radio: old }, 80);
  s.setSession({ setRate: () => {} } as unknown as SimTransport, {} as SessionInfo);
  s.receiveFrame(frame(0, [], 0), 96);
  s.receiveFrame(frame(1), 112);
  expect(useStore.getState().curr!.radio).toBeUndefined();
});

test("the Layers panel's toggles (C13): toggleLayer flips one layer and leaves the rest; a new session restores the defaults, every layer shown", () => {
  onTestFinished(() => useStore.setState({ layers: LAYER_DEFAULTS }));
  const s = useStore.getState();
  expect(s.layers).toEqual(LAYER_DEFAULTS);
  s.toggleLayer('roads');
  expect(useStore.getState().layers).toEqual({ ...LAYER_DEFAULTS, roads: false });
  useStore.getState().toggleLayer('links');
  useStore.getState().toggleLayer('roads');
  expect(useStore.getState().layers).toEqual({ ...LAYER_DEFAULTS, links: false });
  // The defaults themselves are never edited: a toggle makes a new record, which draws one frame (`layers` is drawn).
  expect(LAYER_DEFAULTS.links).toBe(true);
  s.setSession({ setRate: () => {} } as unknown as SimTransport, {} as SessionInfo);
  expect(useStore.getState().layers).toBe(LAYER_DEFAULTS);
});

test('the Comms layer (C) is one of the toggles, off by default: toggleLayer flips it alone, and a new session turns it off again (M2 §9; M2a Task 11)', () => {
  onTestFinished(() => useStore.setState({ layers: LAYER_DEFAULTS }));
  expect(useStore.getState().layers.comms).toBe(false);
  useStore.getState().toggleLayer('comms');
  expect(useStore.getState().layers).toEqual({ ...LAYER_DEFAULTS, comms: true });
  useStore.getState().setSession({ setRate: () => {} } as unknown as SimTransport, {} as SessionInfo);
  expect(useStore.getState().layers).toBe(LAYER_DEFAULTS);
  expect(LAYER_DEFAULTS.comms).toBe(false);
});

test('the list slot opens on Tracks; a new panel or a new session clears its search; a hover is set only when it names another entity (design §4.8; R8)', () => {
  onTestFinished(() => useStore.setState({ listPanel: 'tracks', listQuery: '', hover: null }));
  const s = useStore.getState();
  expect(s.listPanel).toBe('tracks');
  s.setListQuery('T03');
  s.setListPanel(null);
  expect([useStore.getState().listPanel, useStore.getState().listQuery]).toEqual([null, '']);
  s.setListPanel('tracks');
  s.setListQuery('39');
  // The same entity again (a row entered twice, a focus after a hover) is no change: the canvas draws for none.
  s.setHover({ kind: 'track', origin: 2, seq: 1 });
  const hover = useStore.getState().hover;
  s.setHover({ kind: 'track', origin: 2, seq: 1 });
  expect(useStore.getState().hover).toBe(hover);
  s.setHover({ kind: 'drone', id: 2 });
  expect(useStore.getState().hover).toEqual({ kind: 'drone', id: 2 });
  // The new kinds too (E9): the same ghost or area again, a new object from the list's next read, keeps the hover; another
  // ghost or area changes it, so the ring moves (one frame each).
  for (const [same, other] of [
    [{ kind: 'vehicle', v: 2 }, { kind: 'vehicle', v: 3 }],
    [{ kind: 'area', i: 1 }, { kind: 'area', i: 0 }],
  ] as const) {
    s.setHover({ ...same });
    const held = useStore.getState().hover;
    s.setHover({ ...same });
    expect(useStore.getState().hover).toBe(held);
    s.setHover({ ...other });
    expect(useStore.getState().hover).toEqual(other);
  }
  s.setSession({ setRate: () => {} } as unknown as SimTransport, {} as SessionInfo);
  expect([useStore.getState().listPanel, useStore.getState().listQuery, useStore.getState().hover]).toEqual(['tracks', '', null]);
});

test('an entry to focus opens the Alerts panel, a card in the list slot giving way first below 1500 px; the panel clears it, and so does a new session (C7, C16; F3)', () => {
  onTestFinished(() => {
    vi.unstubAllGlobals();
    useStore.setState({ listPanel: 'tracks', listQuery: '', selection: null, alertFocus: null });
  });
  useStore.setState({ listPanel: 'tracks', listQuery: 'T03', selection: { kind: 'drone', id: 3 }, alertFocus: null });
  // At the desktop the card docks at the right and stays.
  useStore.getState().focusAlert('lost:41:400');
  expect([useStore.getState().alertFocus, useStore.getState().listPanel, useStore.getState().listQuery, useStore.getState().selection]).toEqual(['lost:41:400', 'alerts', '', { kind: 'drone', id: 3 }]);
  // The panel brought it into view and cleared the request: the panel stays.
  useStore.getState().focusAlert(null);
  expect([useStore.getState().alertFocus, useStore.getState().listPanel]).toEqual([null, 'alerts']);
  // Below 1500 px the card stands in the slot, where the panel would be: it gives way, a plain deselect (no focus handed back).
  vi.stubGlobal('window', { innerWidth: 1366 });
  useStore.setState({ listPanel: 'tracks' });
  useStore.getState().focusAlert('lost:41:400');
  expect([useStore.getState().selection, useStore.getState().returnTo, useStore.getState().listPanel]).toEqual([null, null, 'alerts']);
  // Clearing the request leaves a selection made since alone.
  useStore.setState({ selection: { kind: 'drone', id: 3 } });
  useStore.getState().focusAlert(null);
  expect(useStore.getState().selection).toEqual({ kind: 'drone', id: 3 });
  useStore.setState({ alertFocus: 'lost:41:400' });
  useStore.getState().setSession({ setRate: () => {} } as unknown as SimTransport, {} as SessionInfo);
  expect(useStore.getState().alertFocus).toBeNull();
  // A request whose row never came goes with the panel: another panel, or the slot collapsed, never answers it later
  // (Task 7 review m-12). Opening Alerts again keeps none.
  for (const panel of ['tracks', null] as const) {
    useStore.setState({ listPanel: 'alerts', alertFocus: 'lost:41:400' });
    useStore.getState().setListPanel(panel);
    expect(useStore.getState().alertFocus, String(panel)).toBeNull();
  }
  useStore.setState({ listPanel: 'tracks', alertFocus: null });
  useStore.getState().setListPanel('alerts');
  expect(useStore.getState().alertFocus).toBeNull();
});

test("a jump's entry or order is shown without taking the focus: focusAlert's take option, and an order card to bring into view that goes with its panel (F34; the controller's ruling on Task 10 review I-2; m-4)", () => {
  onTestFinished(() => useStore.setState({ listPanel: 'tracks', listQuery: '', selection: null, alertFocus: null, alertFocusTakes: true, orderReveal: null }));
  useStore.setState({ listPanel: 'tracks', selection: null, alertFocus: null, alertFocusTakes: true, orderReveal: null });
  // A deliberate move into the panel (a lost square clicked, the red toast's Go to) takes the focus; a jump does not.
  useStore.getState().focusAlert('lost:41:400');
  expect([useStore.getState().alertFocus, useStore.getState().alertFocusTakes, useStore.getState().listPanel]).toEqual(['lost:41:400', true, 'alerts']);
  useStore.getState().focusAlert('lost:41:400', { take: false });
  expect([useStore.getState().alertFocus, useStore.getState().alertFocusTakes]).toEqual(['lost:41:400', false]);
  // Answered (or dropped), the next request takes the focus unless it says otherwise.
  useStore.getState().focusAlert(null);
  expect([useStore.getState().alertFocus, useStore.getState().alertFocusTakes]).toEqual([null, true]);
  useStore.getState().focusAlert('lost:41:400', { take: false });
  useStore.getState().setListPanel('tracks');
  expect([useStore.getState().alertFocus, useStore.getState().alertFocusTakes]).toEqual([null, true]);
  // An order card to bring into view: kept while Orders shows, answered by the panel, dropped by another panel and by a new
  // session, so a request whose card never came is never answered on a later open.
  useStore.setState({ listPanel: 'orders' });
  useStore.getState().revealOrder(5);
  expect(useStore.getState().orderReveal).toBe(5);
  useStore.getState().revealOrder(null);
  expect([useStore.getState().orderReveal, useStore.getState().listPanel]).toEqual([null, 'orders']);
  useStore.getState().revealOrder(5);
  useStore.getState().setListPanel('alerts');
  expect(useStore.getState().orderReveal).toBeNull();
  useStore.setState({ listPanel: 'orders', orderReveal: 6, alertFocus: 'lost:41:400', alertFocusTakes: false });
  useStore.getState().setSession({ setRate: () => {} } as unknown as SimTransport, {} as SessionInfo);
  expect([useStore.getState().orderReveal, useStore.getState().alertFocus, useStore.getState().alertFocusTakes]).toEqual([null, null, true]);
});

test("a new Attention entry's polite note: each shown counts, it clears, and a switch of lens or a new session drops it, whose words name tracks as the lens left did (Task 7 review m-9; the Lenses constraint)", () => {
  onTestFinished(() => useStore.setState({ attentionNote: null, lens: 'picture', viewDrone: null, selection: null }));
  const s = useStore.getState();
  const seq = s.attentionNoteSeq;
  s.showAttentionNote('Needs attention: T006, unheld for 0:10');
  s.showAttentionNote('Needs attention: T006, unheld for 0:10');
  expect([useStore.getState().attentionNote, useStore.getState().attentionNoteSeq]).toEqual(['Needs attention: T006, unheld for 0:10', seq + 2]);
  s.showAttentionNote(null);
  expect(useStore.getState().attentionNote).toBeNull();
  s.showAttentionNote('Needs attention: T006, unheld for 0:10');
  useStore.setState({ selection: { kind: 'drone', id: 4 } });
  s.setLens('view');
  expect(useStore.getState().attentionNote).toBeNull();
  s.showAttentionNote('Needs attention: D4·#2, unheld for 0:10');
  s.setSession({ setRate: () => {} } as unknown as SimTransport, {} as SessionInfo);
  expect(useStore.getState().attentionNote).toBeNull();
});

/** A frame at `tick` as the worker sends one: a seek's preview, or not; stepped `ticksStepped` ticks (0 for a seek's frame). */
const frameAt = (tick: number, { preview, ticksStepped = 1 }: { preview: boolean; ticksStepped?: number }) => frame(tick, [], ticksStepped, preview);

/** A red toast's entry for loss `num` at tick 400, at the origin (its words and Go to read no more). */
const lostEntry = (num: number) => ({ ackKey: `lost:${num}:400@400`, key: `lost:${num}:400`, number: num, track: { origin: 1, seq: num }, e: 0, n: 0 });

/** The real event logs `tools/fixtures/alert-logs.mjs` writes from the engine (Task 1 review's cases for Task 8). */
const LOGS = JSON.parse(readFileSync(new URL('../ui/fixtures/alert-logs.json', import.meta.url), 'utf8')) as { lost: { events: SimEvent[] }; duplicates: { seed: number; events: SimEvent[] }[] };

describe('the red toast (design §4.9; notes §3.2; M1.5c Task 8)', () => {
  beforeEach(() => useStore.setState({ alertToast: null, acks: new Map(), session: null, events: [], curr: null, prev: null, lens: 'picture', viewDrone: null, selection: null }));
  afterEach(() => useStore.setState({ alertToast: null, acks: new Map(), session: null, events: [], curr: null }));

  test('acknowledging a toast entry drops it from the red toast, which closes when none is left (notes §3.2; D7)', () => {
    useStore.getState().showAlertToast({ entries: [lostEntry(41), lostEntry(42)], onset: 400 });
    const seq = useStore.getState().alertToast!.seq;
    useStore.getState().ackAlert('lost:41:400@400');
    // The rest stays, its count kept: the live region says nothing new.
    expect([useStore.getState().alertToast?.entries.map((x) => x.number), useStore.getState().alertToast?.seq]).toEqual([[42], seq]);
    // An acknowledgment of anything else leaves the toast itself, so it draws nothing for it.
    const shown = useStore.getState().alertToast;
    useStore.getState().ackAlert('stale:10:2545@2545');
    expect(useStore.getState().alertToast).toBe(shown);
    useStore.getState().ackAlert('lost:42:400@400');
    expect(useStore.getState().alertToast).toBeNull();
    expect([...useStore.getState().acks.keys()]).toEqual(['lost:41:400@400', 'stale:10:2545@2545', 'lost:42:400@400']);
  });

  test('its words name each loss as the lens names a track: by station number, and under View as by identity alone (the Lenses constraint)', () => {
    expect(alertToastText([lostEntry(41)], false)).toBe('Track lost: T041');
    expect(alertToastText([lostEntry(41), lostEntry(42)], false)).toBe('Tracks lost: T041, T042');
    expect(alertToastText([lostEntry(41), lostEntry(42)], true)).toBe('Tracks lost: D1·#41, D1·#42');
  });

  test('each toast raised counts, so the same words raised again are announced again; a lens switch leaves it up, a new session drops it (the Lenses constraint)', () => {
    useStore.getState().showAlertToast({ entries: [lostEntry(41)], onset: 400 });
    const first = useStore.getState().alertToast!.seq;
    useStore.getState().showAlertToast({ entries: [lostEntry(41)], onset: 400 });
    expect(useStore.getState().alertToast!.seq).toBe(first + 1);
    // Counted across a close too, never from 1 again: each raise is new to the live region (Task 8 review m-2).
    useStore.getState().showAlertToast(null);
    useStore.getState().showAlertToast({ entries: [lostEntry(41)], onset: 400 });
    expect(useStore.getState().alertToast!.seq).toBe(first + 2);
    // An alarm is annunciated in every view: View as keeps it (its words follow the lens), as the operator's lenses do.
    useStore.setState({ selection: { kind: 'drone', id: 4 } });
    useStore.getState().setLens('view');
    useStore.getState().setLens('truth');
    expect(useStore.getState().alertToast?.entries.map((x) => x.key)).toEqual(['lost:41:400']);
    useStore.getState().setSession({ setRate: () => {} } as unknown as SimTransport, {} as SessionInfo);
    expect(useStore.getState().alertToast).toBeNull();
  });

  test("the red toast rises only for a frame that stepped across a loss: never for a seek's preview or its landing (Review Focus 1)", () => {
    const drop: SimEvent = { tick: 500, kind: { TrackDropped: { track: { origin: 9, seq: 9 }, number: 41, last_measured: { e: 1270, n: 645, tick: 200 }, neighbor: null } } };
    useStore.setState({ session: { tickHz: 10, durationTicks: 12_000 } as SessionInfo, events: [drop], curr: frameAt(450, { preview: false }), alertToast: null });
    const stop = watchAlertToasts();
    onTestFinished(stop);
    // Each guard alone: a seek's landing (no ticks stepped), then a preview that stepped, each from before the loss to past it.
    useStore.setState({ curr: frameAt(530, { preview: false, ticksStepped: 0 }) });
    expect(useStore.getState().alertToast).toBeNull();
    useStore.setState({ curr: frameAt(450, { preview: false, ticksStepped: 0 }) });
    useStore.setState({ curr: frameAt(520, { preview: true, ticksStepped: 70 }) });
    expect(useStore.getState().alertToast).toBeNull();
    // Back before it, then playing across it: one toast, naming the loss, its entry what the toast reads and no more.
    useStore.setState({ curr: frameAt(450, { preview: false, ticksStepped: 0 }) });
    useStore.setState({ curr: frameAt(510, { preview: false, ticksStepped: 60 }) });
    expect(useStore.getState().alertToast?.entries).toEqual([{ ackKey: 'lost:41:500@500', key: 'lost:41:500', number: 41, track: { origin: 9, seq: 9 }, e: 1270, n: 645 }]);
    expect(useStore.getState().alertToast?.onset).toBe(500);
    // Playing on past it raises nothing more; a frame on its own tick is no crossing.
    const shown = useStore.getState().alertToast;
    useStore.setState({ curr: frameAt(520, { preview: false, ticksStepped: 10 }) });
    expect(useStore.getState().alertToast).toBe(shown);
  });

  test('losses within 5 s of the toast’s first share it; a later one raises its own (notes §3.2)', () => {
    const drop = (tick: number, number: number): SimEvent => ({ tick, kind: { TrackDropped: { track: { origin: 9, seq: number }, number, last_measured: { e: 0, n: 0, tick: tick - 300 }, neighbor: null } } });
    useStore.setState({ session: { tickHz: 10, durationTicks: 12_000 } as SessionInfo, events: [drop(500, 41), drop(550, 42), drop(551, 43), drop(700, 44)], curr: frameAt(450, { preview: false }) });
    const stop = watchAlertToasts();
    onTestFinished(stop);
    const keys = () => useStore.getState().alertToast?.entries.map((x) => x.number);
    useStore.setState({ curr: frameAt(510, { preview: false }) });
    const seq = useStore.getState().alertToast!.seq;
    // 5 s on: the first's toast, grown, and announced anew.
    useStore.setState({ curr: frameAt(550, { preview: false }) });
    expect([keys(), useStore.getState().alertToast?.onset, useStore.getState().alertToast?.seq]).toEqual([[41, 42], 500, seq + 1]);
    // 5.1 s on: a toast of its own.
    useStore.setState({ curr: frameAt(560, { preview: false }) });
    expect([keys(), useStore.getState().alertToast?.onset]).toEqual([[43], 551]);
    // Two crossed in one frame share it, the first's onset its own.
    useStore.setState({ curr: frameAt(450, { preview: false, ticksStepped: 0 }), alertToast: null });
    useStore.setState({ curr: frameAt(560, { preview: false, ticksStepped: 110 }) });
    expect([keys(), useStore.getState().alertToast?.onset]).toEqual([[41, 42, 43], 500]);
  });

  test('the real cases: playing across a track Cut Off loses raises its toast at the last measured position; across a likely duplicate, none (Task 1 review)', () => {
    // The lost track's log ends in its drop, with no neighbor, as the engine logged it: the toast's entry is read from that
    // event, so it holds whichever track the log is of (Cut Off seed 10's T013, dropped at 3,297, as this is written).
    const last = LOGS.lost.events.at(-1)!;
    if (!('TrackDropped' in last.kind) || last.kind.TrackDropped.neighbor !== null) throw new Error("the lost track's log does not end in a drop with no neighbor");
    const { number, track, last_measured: where } = last.kind.TrackDropped;
    useStore.setState({ session: { tickHz: 10, durationTicks: 12_000 } as SessionInfo, events: LOGS.lost.events, curr: frameAt(last.tick - 9, { preview: false }) });
    const stop = watchAlertToasts();
    onTestFinished(stop);
    useStore.setState({ curr: frameAt(last.tick + 1, { preview: false, ticksStepped: 10 }) });
    const key = `lost:${number}:${last.tick}`;
    expect(useStore.getState().alertToast?.entries).toEqual([{ ackKey: `${key}@${last.tick}`, key, number, track, e: where.e, n: where.n }]);
    expect(LOGS.duplicates.length).toBe(3);
    for (const d of LOGS.duplicates) {
      const at = d.events.at(-1)!.tick;
      useStore.setState({ alertToast: null, events: d.events, curr: frameAt(at - 10, { preview: false, ticksStepped: 0 }) });
      useStore.setState({ curr: frameAt(at + 10, { preview: false, ticksStepped: 20 }) });
      expect([d.seed, useStore.getState().alertToast]).toEqual([d.seed, null]);
    }
  });

  /** One loss at 500 (T041), the watcher on, the frame at 450: the replay cases' start (Task 8 review I-1, m-1). */
  const replayFrom450 = () => {
    const drop: SimEvent = { tick: 500, kind: { TrackDropped: { track: { origin: 9, seq: 9 }, number: 41, last_measured: { e: 1270, n: 645, tick: 200 }, neighbor: null } } };
    useStore.setState({ session: { tickHz: 10, durationTicks: 12_000 } as SessionInfo, events: [drop], curr: frameAt(450, { preview: false }) });
    onTestFinished(watchAlertToasts());
    /** A seek back to 450 (a landing), then playing across the loss to 510. */
    return () => {
      useStore.setState({ curr: frameAt(450, { preview: false, ticksStepped: 0 }) });
      useStore.setState({ curr: frameAt(510, { preview: false, ticksStepped: 60 }) });
    };
  };

  test('playing again across a loss already acknowledged raises no red toast: an acknowledgment survives seeks, and an acknowledged alarm is never annunciated again (Task 8 review I-1; ISA-18.2)', () => {
    const replay = replayFrom450();
    useStore.setState({ curr: frameAt(510, { preview: false, ticksStepped: 60 }) });
    expect(useStore.getState().alertToast?.entries.map((x) => x.key)).toEqual(['lost:41:500']);
    useStore.getState().ackAlert('lost:41:500@500');
    expect(useStore.getState().alertToast).toBeNull();
    replay();
    expect(useStore.getState().alertToast, 'a toast for an acknowledged loss').toBeNull();
    // Not vacuous: without the acknowledgment the same replay raises it.
    useStore.setState({ acks: new Map() });
    replay();
    expect(useStore.getState().alertToast?.entries.map((x) => x.key)).toEqual(['lost:41:500']);
  });

  test('an entry acknowledged already still leaves the toast on its Acknowledge, which closes it; the acknowledgments stay as they were (Task 8 review I-1)', () => {
    useStore.getState().ackAlert('lost:41:400@400');
    const acks = useStore.getState().acks;
    useStore.getState().showAlertToast({ entries: [lostEntry(41), lostEntry(42)], onset: 400 });
    // What the toast's Acknowledge does: each entry, the one held already among them.
    useStore.getState().ackAlert('lost:41:400@400');
    expect([useStore.getState().alertToast?.entries.map((x) => x.number), useStore.getState().acks]).toEqual([[42], acks]);
    useStore.getState().ackAlert('lost:42:400@400');
    expect(useStore.getState().alertToast).toBeNull();
    // A key held already and on no toast changes nothing: the same map, nothing drawn.
    const held = useStore.getState().acks;
    useStore.getState().ackAlert('lost:42:400@400');
    expect(useStore.getState().acks).toBe(held);
  });

  test('playing again across a loss while its toast is still up names it once, not twice, and raises nothing new (Task 8 review m-1)', () => {
    const replay = replayFrom450();
    useStore.setState({ curr: frameAt(510, { preview: false, ticksStepped: 60 }) });
    const shown = useStore.getState().alertToast;
    replay();
    expect(useStore.getState().alertToast).toBe(shown);
    expect(shown?.entries.map((x) => x.key)).toEqual(['lost:41:500']);
  });

  test('a frame landing on a loss’s own tick, then a step on, raises one toast, once (Task 8 review P4)', () => {
    replayFrom450();
    useStore.setState({ curr: frameAt(500, { preview: false, ticksStepped: 50 }) });
    const seq = useStore.getState().alertToast?.seq;
    useStore.setState({ curr: frameAt(510, { preview: false, ticksStepped: 10 }) });
    expect([seq !== undefined, useStore.getState().alertToast?.seq, useStore.getState().alertToast?.entries.length]).toEqual([true, seq, 1]);
  });

  test('a branch takes from the red toast the losses after it, by the acknowledgments’ rule: its Acknowledge stores nothing past the branch, and the same loss in the new future arrives unacknowledged (final review m-1; notes §3.2)', () => {
    onTestFinished(() => useStore.setState({ horizon: 0, jumpNote: null }));
    const drop: SimEvent = { tick: 2604, kind: { TrackDropped: { track: { origin: 9, seq: 4 }, number: 4, last_measured: { e: 1270, n: 645, tick: 2400 }, neighbor: null } } };
    useStore.setState({ session: { tickHz: 10, durationTicks: 12_000 } as SessionInfo, events: [drop], horizon: 3000, curr: frameAt(2590, { preview: false }) });
    onTestFinished(watchAlertToasts());
    useStore.setState({ curr: frameAt(2610, { preview: false, ticksStepped: 20 }) });
    const shown = useStore.getState().alertToast;
    expect(shown?.entries.map((x) => x.ackKey)).toEqual(['lost:4:2604@2604']);
    // A branch at the loss's own tick keeps it, the same event in every future (as one past it does: an input sent as the
    // run plays branches at the tick shown): the toast stays itself, drawing nothing.
    applyBranch([drop], 2604);
    expect(useStore.getState().alertToast).toBe(shown);
    // Sought back within its 8 s, an input sent there: the worker branches at 2,000, before the loss.
    useStore.setState({ curr: frameAt(2000, { preview: false, ticksStepped: 0 }) });
    applyBranch([], 2000);
    // What the toast's Acknowledge does (`AlertToast`), on whatever toast is up: nothing, since the branch took its loss.
    for (const x of useStore.getState().alertToast?.entries ?? []) useStore.getState().ackAlert(x.ackKey);
    expect([useStore.getState().alertToast, [...useStore.getState().acks]]).toEqual([null, []]);
    // The new future loses the same number at the same tick, under the old key: played across, it raises its own toast.
    useStore.setState({ events: [drop] });
    useStore.setState({ curr: frameAt(2610, { preview: false, ticksStepped: 610 }) });
    expect([useStore.getState().alertToast?.entries.map((x) => x.ackKey), useStore.getState().acks.has('lost:4:2604@2604')]).toEqual([['lost:4:2604@2604'], false]);
  });
});

/*
 * A tripwire on zustand's own behavior, which a store subscriber must not assume away (Task 8 review m-5): a `set` made
 * inside a listener (the red toast's watcher raising a toast as a frame arrives) reaches the listeners after it twice,
 * first nested, with the frame already in their previous state, then in the outer loop, with the newest state against
 * the outer set's previous one. So a listener after the watcher that diffs `alertToast` against its `prev` sees the raise
 * twice; one that diffs `curr` sees the frame once. A subscriber that acts on such a change must compare with the state
 * it last saw, as the smoke test's toast recorder does, or be idempotent, as the toast's focus hand-back is.
 */
test('a set made inside a store listener reaches later listeners twice, the second time against the outer previous state (zustand; Task 8 review m-5)', () => {
  const drop: SimEvent = { tick: 500, kind: { TrackDropped: { track: { origin: 9, seq: 9 }, number: 41, last_measured: { e: 1270, n: 645, tick: 200 }, neighbor: null } } };
  useStore.setState({ alertToast: null, acks: new Map(), session: { tickHz: 10, durationTicks: 12_000 } as SessionInfo, events: [drop], curr: frameAt(450, { preview: false }) });
  const seen: Record<'before' | 'after', string[]> = { before: [], after: [] };
  const note = (who: 'before' | 'after') => (s: SkeinState, p: SkeinState) => {
    if (s.curr !== p.curr) seen[who].push(`curr ${p.curr?.tick}->${s.curr?.tick}`);
    if (s.alertToast !== p.alertToast) seen[who].push(`toast ${p.alertToast === null ? 'none' : 'up'}->${s.alertToast === null ? 'none' : 'up'}`);
  };
  const offs = [useStore.subscribe(note('before')), watchAlertToasts(), useStore.subscribe(note('after'))];
  try {
    useStore.setState({ curr: frameAt(510, { preview: false, ticksStepped: 60 }) });
  } finally {
    for (const off of offs) off();
    useStore.setState({ alertToast: null, session: null, events: [], curr: null });
  }
  expect(seen).toEqual({ before: ['curr 450->510', 'toast none->up'], after: ['toast none->up', 'curr 450->510', 'toast none->up'] });
});

test("Show factors is closed at first, and stays as the operator left it from one drone's card to the next (design §5; R14)", () => {
  onTestFinished(() => useStore.setState({ factorsOpen: { drone: false }, selection: null }));
  const s = useStore.getState();
  expect(s.factorsOpen).toEqual({ drone: false });
  s.select({ kind: 'drone', id: 3 });
  s.toggleFactors('drone');
  expect(useStore.getState().factorsOpen).toEqual({ drone: true });
  // Another drone, a track, a deselect: the card that opens next shows the math as it was left.
  s.select({ kind: 'drone', id: 4 });
  s.select({ kind: 'track', origin: 2, seq: 1 });
  s.select(null);
  expect(useStore.getState().factorsOpen).toEqual({ drone: true });
  s.toggleFactors('drone');
  expect(useStore.getState().factorsOpen).toEqual({ drone: false });
});

test('closing a card hands the focus back to the row of what it showed; a plain deselect moves no focus (design §3.2 F3, M11)', () => {
  onTestFinished(() => useStore.setState({ selection: null, returnTo: null }));
  useStore.getState().select({ kind: 'track', origin: 12, seq: 3 });
  useStore.getState().select(null);
  expect(useStore.getState().returnTo).toBeNull();
  useStore.getState().select({ kind: 'track', origin: 12, seq: 3 });
  useStore.getState().closeCard();
  expect([useStore.getState().returnTo, useStore.getState().selection]).toEqual(['track:12.3', null]);
  useStore.getState().select({ kind: 'drone', id: 4 });
  expect(useStore.getState().returnTo).toBeNull();
  // Handed back (the list, or the panel when no list is open): nothing more to return. With no card, nothing to hand back.
  useStore.getState().closeCard();
  expect(useStore.getState().returnTo).toBe('drone:4');
  useStore.getState().focusReturned();
  expect(useStore.getState().returnTo).toBeNull();
  useStore.getState().closeCard();
  expect(useStore.getState().returnTo).toBeNull();
});

test("a closed track card hands the focus back to the row of the track its station number names at the tick shown, never to another track's row by the identity it shares; with none in the picture, to where it came from (F38)", () => {
  onTestFinished(() => useStore.setState({ selection: null, returnTo: null, curr: null, lens: 'picture' }));
  // Cut Off seed 1: T014 selected at the head as D1·#13. At T+03:20 D1·#13 is T006, and T014 is not yet in the picture.
  const t014 = { kind: 'track' as const, origin: 1, seq: 13, number: 14 };
  useStore.setState({ curr: tracked(2000, [[1, 13, 6], [5, 2, 3]]), selection: t014, lens: 'picture' });
  useStore.getState().closeCard();
  // `none`, which no row's `data-sel` holds, so the panel hands the focus to the card's opener or the rail.
  expect([useStore.getState().returnTo, useStore.getState().selection]).toEqual(['none', null]);
  // At T+06:50 T014 is D25·#5: its row.
  useStore.setState({ curr: tracked(4100, [[5, 2, 3], [25, 5, 14]]), selection: t014, returnTo: null });
  useStore.getState().closeCard();
  expect(useStore.getState().returnTo).toBe('track:25.5');
});

test("a jump's named drones: at most MAX_NAMED, none for an empty list, cleared with the notice line, by any other notice and by a new session (R13; H7)", () => {
  onTestFinished(() => useStore.setState({ named: null, jumpNote: null }));
  const s = useStore.getState();
  expect(s.named).toBeNull();
  const before = performance.now();
  s.showJump('Jumped to T+01:41 · D7 → D38 · T004');
  s.nameDrones([38, 7]);
  const named = useStore.getState().named!;
  expect(named.drones).toEqual([38, 7]);
  expect(named.at).toBeGreaterThanOrEqual(before);
  s.nameDrones(Array.from({ length: MAX_NAMED + 3 }, (_, i) => i + 1));
  expect(useStore.getState().named!.drones).toHaveLength(MAX_NAMED);
  s.nameDrones([]);
  expect(useStore.getState().named).toBeNull();
  // The labels go with the notice that explains them: `JumpNote`'s timeout clears both, so `holdNotices` holds both.
  s.nameDrones([38, 7]);
  s.showJump(null);
  expect(useStore.getState().named).toBeNull();
  // Another notice in the line (a branch, "No later event", the next jump's) takes the labels with the words it replaces.
  s.nameDrones([38, 7]);
  s.showJump('Timeline branched at T+01:40; the earlier future is discarded');
  expect(useStore.getState().named).toBeNull();
  s.nameDrones([38, 7]);
  s.setSession({ setRate: () => {} } as unknown as SimTransport, {} as SessionInfo);
  expect(useStore.getState().named).toBeNull();
});

test("a switch of lens, or of the drone viewed, clears the notice line and the named drones made in the lens left: no station number shows under View as (Task 10 review I-1)", () => {
  onTestFinished(() => useStore.setState({ named: null, jumpNote: null, lens: 'picture', viewDrone: null, viewResult: null, selection: null }));
  const s = useStore.getState();
  s.select({ kind: 'drone', id: 38 });
  s.showJump('Jumped to T+01:41 · D7 → D38 · T004');
  s.nameDrones([38, 7]);
  // A test holding the notices (`holdNotices`) swallows `showJump(null)`: the switch clears them all the same.
  const show = useStore.getState().showJump;
  useStore.setState({ showJump: (note) => (note === null ? undefined : show(note)) });
  useStore.getState().setLens('view');
  expect([useStore.getState().lens, useStore.getState().jumpNote, useStore.getState().named]).toEqual(['view', null, null]);
  // Nothing switched (View as the same drone again, or refused): the line stays.
  useStore.getState().showJump('Jumped to T+01:44 · D14 → D26 · D38·#2');
  useStore.getState().nameDrones([38]);
  useStore.getState().setLens('view');
  expect([useStore.getState().jumpNote, useStore.getState().named?.drones]).toEqual(['Jumped to T+01:44 · D14 → D26 · D38·#2', [38]]);
  // Another drone viewed, then back to the picture: each clears.
  useStore.getState().select({ kind: 'drone', id: 5 });
  useStore.getState().setLens('view');
  expect([useStore.getState().viewDrone, useStore.getState().jumpNote, useStore.getState().named]).toEqual([5, null, null]);
  useStore.getState().showJump('Jumped to T+01:44 · D14 → D26 · D38·#2');
  useStore.getState().setLens('picture');
  expect(useStore.getState().jumpNote).toBeNull();
  useStore.setState({ showJump: show });
});

test('a switch of lens clears a toast made in the lens left, and a refusal that lands under View as names its track by its own identity: no station number shows under View as (final review m-1)', async () => {
  onTestFinished(() => useStore.setState({ toast: null, lens: 'picture', viewDrone: null, viewResult: null, selection: null, transport: null, events: [], curr: null, pending: [] }));
  const s = useStore.getState();
  s.select({ kind: 'drone', id: 38 });
  s.showToast('High priority refused: T039 is not in the operator picture at the time shown');
  useStore.getState().setLens('view');
  expect([useStore.getState().lens, useStore.getState().toast]).toEqual(['view', null]);
  // Back to the picture: a toast made under View as goes too.
  useStore.getState().showToast('High priority is set from the operator picture: press 1 to return to it');
  useStore.getState().setLens('picture');
  expect(useStore.getState().toast).toBeNull();
  // A refusal of an input sent in the picture that lands after the switch: by the identity, never the number the log gave it.
  const reason = 'invalid operator input: SetTrackPriority.track T2.3 is not in the operator picture; it may have been renamed or dropped';
  let refuse: (e: Error) => void = () => {};
  const confirmed: SimEvent = { tick: 3000, kind: { TrackConfirmed: { track: { origin: 2, seq: 3 }, number: 39 } } };
  useStore.setState({ transport: transportWith(() => new Promise<number>((_, reject) => (refuse = reject))), events: [confirmed], curr: frame(3100, []) });
  const sent = useStore.getState().sendInput(trackPriorityInput({ origin: 2, seq: 3 }, true));
  useStore.getState().setLens('view');
  refuse(new Error(reason));
  await sent;
  expect(useStore.getState().toast).toBe('High priority refused: D2·#3 is not in the operator picture; it may have been renamed or dropped');
  // In the picture the same refusal names the number (F38).
  useStore.getState().setLens('picture');
  useStore.setState({ transport: transportWith(() => Promise.reject(new Error(reason))) });
  await useStore.getState().sendInput(trackPriorityInput({ origin: 2, seq: 3 }, true));
  expect(useStore.getState().toast).toBe('High priority refused: T039 is not in the operator picture; it may have been renamed or dropped');
});

test('the session keeps the epoch it started with; seeks and branches never move it (C11)', () => {
  onTestFinished(() => useStore.setState({ transport: null, session: null, epochMs: 0, seekTo: null, seekSince: null, events: [], horizon: 0 }));
  // As the other session tests build them, with the seek this one sends answered at once.
  const fakeTransport = () => ({ setRate: () => {}, seek: () => Promise.resolve() }) as unknown as SimTransport;
  const fakeSession = () => ({ durationTicks: 12_000, tickHz: 10 }) as SessionInfo;
  useStore.getState().setSession(fakeTransport(), fakeSession(), 1_790_000_000_000);
  void useStore.getState().seek(500);
  useStore.getState().resetEvents([], 400);
  expect(useStore.getState().epochMs).toBe(1_790_000_000_000);
  // A new session starts its own: by default the moment it starts, never the last session's.
  const before = Date.now();
  useStore.getState().setSession(fakeTransport(), fakeSession());
  expect(useStore.getState().epochMs).toBeGreaterThanOrEqual(before);
  expect(useStore.getState().epochMs).toBeLessThanOrEqual(Date.now());
});

test('a URL epoch refused is a fact of the session, kept for the DTG’s tooltip through seeks and branches; a new session starts without it (Task 5 review m-1)', () => {
  onTestFinished(() => useStore.setState({ transport: null, session: null, epochMs: 0, epochIgnored: false, seekTo: null, seekSince: null, events: [], horizon: 0 }));
  const fakeTransport = () => ({ setRate: () => {}, seek: () => Promise.resolve() }) as unknown as SimTransport;
  const fakeSession = () => ({ durationTicks: 12_000, tickHz: 10 }) as SessionInfo;
  expect(useStore.getInitialState().epochIgnored).toBe(false);
  useStore.getState().setSession(fakeTransport(), fakeSession(), 1_790_000_000_000, true);
  void useStore.getState().seek(500);
  useStore.getState().resetEvents([], 400);
  expect([useStore.getState().epochMs, useStore.getState().epochIgnored]).toEqual([1_790_000_000_000, true]);
  useStore.getState().setSession(fakeTransport(), fakeSession(), 1_790_000_000_000);
  expect(useStore.getState().epochIgnored).toBe(false);
});

describe('the basemap (design §4.4 F14, §4.11; E5, E6; Review Focus 1)', () => {
  const tile = { cols: 1024, rows: 1024, cell_m: 10 } as SessionInfo['terrain']['header'];
  const session = (url = 'http://h/tiles/v/tile.json') => ({ ...fakeSession(), terrain: { url, header: tile } }) as SessionInfo;
  const drape = (tileUrl: string) => ({ tileUrl, header: {} as ImageryHeader, textures: [] });
  let resolve: (r: Awaited<ReturnType<typeof imageryLoader.load>>) => void = () => {};
  const load = vi.fn(() => new Promise<Awaited<ReturnType<typeof imageryLoader.load>>>((r) => (resolve = r)));
  const real = imageryLoader.load;
  beforeEach(() => {
    load.mockClear();
    imageryLoader.load = load;
    useStore.setState({ session: session(), basemap: 'relief', imagery: null, imageryState: 'idle', contourMemory: { relief: true, imagery: false }, layers: LAYER_DEFAULTS, toast: null });
  });
  afterEach(() => void (imageryLoader.load = real));

  test('the first switch loads once, shows Imagery when the drape lands, and a second press while it loads fetches nothing more', async () => {
    useStore.getState().setBasemap('imagery');
    useStore.getState().setBasemap('relief');
    useStore.getState().setBasemap('imagery');
    expect([load.mock.calls.length, useStore.getState().imageryState]).toEqual([1, 'loading']);
    resolve({ imagery: drape('http://h/tiles/v/tile.json') });
    await vi.waitFor(() => expect(useStore.getState().imagery).not.toBeNull());
    expect([useStore.getState().basemap, useStore.getState().imageryState]).toEqual(['imagery', 'idle']);
    useStore.getState().setBasemap('relief');
    useStore.getState().setBasemap('imagery');
    expect(load.mock.calls.length).toBe(1);
  });

  test('a failure returns to Relief, says why once, and the next switch tries again', async () => {
    useStore.getState().setBasemap('imagery');
    resolve({ problem: 'failed', why: 'imagery-ne.jpg not loaded' });
    await vi.waitFor(() => expect(useStore.getState().imageryState).toBe('failed'));
    expect([useStore.getState().basemap, useStore.getState().toast]).toEqual(['relief', 'Imagery could not be loaded: the map stays on Relief']);
    useStore.getState().setBasemap('imagery');
    expect([load.mock.calls.length, useStore.getState().imageryState]).toEqual([2, 'loading']);
    resolve({ problem: 'none', why: 'this terrain has no imagery' });
    await vi.waitFor(() => expect(useStore.getState().toast).toBe('This terrain has no imagery: the map stays on Relief'));
  });

  test("a drape that lands after a new session is dropped: the old tile's imagery never shows on the new one", async () => {
    useStore.getState().setBasemap('imagery');
    useStore.setState({ session: session('http://h/tiles/other/tile.json'), basemap: 'relief', imageryState: 'idle' });
    resolve({ imagery: drape('http://h/tiles/v/tile.json') });
    await new Promise((r) => setTimeout(r, 0));
    expect([useStore.getState().imagery, useStore.getState().basemap]).toEqual([null, 'relief']);
  });

  test("contours follow the basemap shown: Relief's until the drape lands, then off; each basemap remembers the last choice (E6)", async () => {
    const s = () => useStore.getState();
    s().setBasemap('imagery');
    // Still Relief on the map while the drape loads: its contours stay.
    expect([s().basemap, s().layers.contours]).toEqual(['imagery', true]);
    resolve({ imagery: drape('http://h/tiles/v/tile.json') });
    await vi.waitFor(() => expect(s().imagery).not.toBeNull());
    expect(s().layers.contours).toBe(false);
    s().toggleLayer('contours');
    s().setBasemap('relief');
    expect(s().layers.contours).toBe(true);
    s().toggleLayer('contours');
    s().setBasemap('imagery');
    expect(s().layers.contours).toBe(true);
    s().setBasemap('relief');
    expect(s().layers.contours).toBe(false);
  });

  test('no switch without a session', () => {
    useStore.setState({ session: null });
    useStore.getState().setBasemap('imagery');
    expect([useStore.getState().basemap, load.mock.calls.length]).toEqual(['relief', 0]);
  });

  test('Relief chosen again while the drape loads stays Relief when it lands, its contours on, the drape kept for the next switch (m-2)', async () => {
    const s = () => useStore.getState();
    s().setBasemap('imagery');
    s().setBasemap('relief');
    resolve({ imagery: drape('http://h/tiles/v/tile.json') });
    await vi.waitFor(() => expect(s().imagery).not.toBeNull());
    expect([s().basemap, s().layers.contours, s().imageryState]).toEqual(['relief', true, 'idle']);
    // The next switch shows it at once, fetching nothing.
    s().setBasemap('imagery');
    expect([s().basemap, s().layers.contours, load.mock.calls.length]).toEqual(['imagery', false, 1]);
  });

  // The final review (m-5): B, then B again while the drape loaded, left `Loading imagery…` up on Relief until the fetch
  // ended, up to 30 s a file on a stalled host, and a failure then said the map stays on Relief, which the operator chose.
  test("the drape's load speaks only while Imagery is the chosen basemap: its loading cue, and its failure's toast; a load Relief was chosen again during ends in the background, saying nothing, the Basemap caption alone telling (the final review's m-5)", async () => {
    const s = () => useStore.getState();
    // The cue's condition: a load running, Imagery chosen.
    const cue = (basemap: SkeinState['basemap'], imageryState: SkeinState['imageryState']) => imageryLoading({ basemap, imageryState });
    expect([cue('imagery', 'loading'), cue('relief', 'loading'), cue('imagery', 'idle'), cue('imagery', 'failed'), cue('relief', 'idle')]).toEqual([true, false, false, false, false]);
    // B: the cue's load. B again while it loads: Relief, the load still running, the cue gone; B once more: back.
    s().setBasemap('imagery');
    expect([s().imageryState, imageryLoading(s())]).toEqual(['loading', true]);
    s().setBasemap('relief');
    expect([s().imageryState, imageryLoading(s())]).toEqual(['loading', false]);
    s().setBasemap('imagery');
    expect([imageryLoading(s()), load.mock.calls.length]).toEqual([true, 1]);
    // Relief chosen again, and the load fails: no toast; the map stays on Relief, the caption says it could not be loaded.
    s().setBasemap('relief');
    resolve({ problem: 'failed', why: 'imagery-ne.jpg not loaded' });
    await vi.waitFor(() => expect(s().imageryState).toBe('failed'));
    expect([s().basemap, s().toast, imageryLoading(s())]).toEqual(['relief', null, false]);
    // The next B tries again, and its failure, Imagery chosen, says so.
    s().setBasemap('imagery');
    expect([load.mock.calls.length, imageryLoading(s())]).toEqual([2, true]);
    resolve({ problem: 'failed', why: 'imagery-ne.jpg not loaded' });
    await vi.waitFor(() => expect(s().toast).toBe('Imagery could not be loaded: the map stays on Relief'));
    expect(s().basemap).toBe('relief');
  });

  test("the stage's loading cue reads that condition, and no bare test of the load drives it (the final review's m-5)", () => {
    const chrome = readFileSync(new URL('../ui/StageChrome.tsx', import.meta.url), 'utf8');
    const start = chrome.indexOf('function ImageryStatus()');
    const cue = chrome.slice(start, chrome.indexOf('\n}\n', start));
    expect([start >= 0, cue.includes('useStore(imageryLoading)'), /imageryState\s*===\s*'loading'/.test(chrome)]).toEqual([true, true, false]);
  });

  test("a new session starts on Relief, its contours on and each basemap's memory at its default; the drape stays for the same tile, and another tile's is disposed, its decoded bitmaps closed (m-5)", () => {
    const dispose = vi.fn();
    const close = vi.fn();
    const kept = { tileUrl: 'http://h/tiles/v/tile.json', header: {} as ImageryHeader, textures: [{ dispose, image: { close } }, { dispose, image: { close } }] as unknown as Imagery['textures'] };
    useStore.setState({ basemap: 'imagery', imagery: kept, imageryState: 'failed', contourMemory: { relief: false, imagery: true }, layers: { ...LAYER_DEFAULTS, contours: false } });
    const transport = { setRate: () => {} } as unknown as SimTransport;
    const now = () => {
      const s = useStore.getState();
      return [s.basemap, s.imagery, s.imageryState, s.contourMemory, s.layers.contours];
    };
    useStore.getState().setSession(transport, session());
    expect(now()).toEqual(['relief', kept, 'idle', { relief: true, imagery: false }, true]);
    expect([dispose.mock.calls.length, close.mock.calls.length]).toEqual([0, 0]);
    useStore.getState().setSession(transport, session('http://h/tiles/other/tile.json'));
    expect(now()).toEqual(['relief', null, 'idle', { relief: true, imagery: false }, true]);
    expect([dispose.mock.calls.length, close.mock.calls.length]).toEqual([2, 2]);
  });
});
