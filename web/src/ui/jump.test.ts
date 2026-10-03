import { beforeEach, expect, test, vi } from 'vitest';
import { useStore } from '../state/store';
import type { Frame } from '../transport/frame';
import type { DroneViewResult, SessionInfo, SimEvent, SimTransport } from '../transport/types';
import { jumpTo } from './jump';

// The camera rig stands outside the unit tests: a jump's fly is a call, checked by its goal.
vi.mock('../scene/CameraRig', () => ({ flyTo: vi.fn() }));

/*
 * A jump to an event (F34, R13; cold visitor #7) through the store, with a transport that lands each seek at once, as the
 * worker does: its landing frame first, then its answer.
 */

const none = new Float32Array(0);
/** A seek's landing frame at `tick` (no ticks stepped, not a preview). */
const landing = (tick: number): Frame => ({
  tick,
  drones: none,
  vehicles: none,
  fleet: none,
  tracks: none,
  links: none,
  events: [],
  stats: { stepMs: 0, ticksStepped: 0, droneMessages: 0, preview: false, at: 0, horizon: 2000 },
});

const id = (origin: number, seq: number) => ({ origin, seq });
// D3 hands T039 (3, 0) to D12 at 400; D8 hands T040 (8, 1) to D2 at 1400. Every number is poison under View as.
const log: SimEvent[] = [
  { tick: 50, kind: { TrackConfirmed: { track: id(3, 0), number: 39 } } },
  { tick: 400, kind: { Custody: { drone: 12, track: id(3, 0), from: 3, number: 39 } } },
  { tick: 900, kind: { TrackDropped: { track: id(5, 5), number: 41, last_measured: { e: 1270, n: 645, tick: 600 }, neighbor: null } } },
  { tick: 1400, kind: { Custody: { drone: 2, track: id(8, 1), from: 8, number: 40 } } },
];

/** A transport whose seeks land at once and whose view query answers `tracks` for the tick shown. */
function transport(tracks: { id: { origin: number; seq: number }; confirmed: boolean }[] = []) {
  const calls = { rates: [] as number[], seeks: [] as number[], views: [] as number[] };
  const t = {
    setRate: (r: number) => calls.rates.push(r),
    seek: async (tick: number) => {
      calls.seeks.push(tick);
      useStore.getState().receiveFrame(landing(tick), performance.now());
    },
    query: async (_kind: 'view', drone: number) => {
      calls.views.push(drone);
      return { view: { id: drone, tick: useStore.getState().curr!.tick, tracks }, coverage: new Uint16Array(0) } as unknown as DroneViewResult;
    },
  };
  return { t: t as unknown as SimTransport, calls };
}

beforeEach(() => {
  const { t } = transport();
  useStore.setState({
    transport: t,
    session: { tickHz: 10, durationTicks: 12_000 } as SessionInfo,
    events: log,
    curr: landing(300),
    prev: null,
    playing: true,
    selection: null,
    named: null,
    jumpNote: null,
    lens: 'picture',
    viewDrone: null,
    viewResult: null,
    seekTo: null,
    seekSince: null,
    landed: 300,
    listPanel: 'tracks',
    listQuery: '',
    alertFocus: null,
  });
});

test('a jump pauses at once and says where it lands; once the seek lands it selects the track the handoff names and names both drones (F34, R13)', async () => {
  const { t, calls } = transport();
  useStore.setState({ transport: t });
  const seq = useStore.getState().selectSeq;
  const jumped = jumpTo(400);
  expect([useStore.getState().playing, calls.rates]).toEqual([false, [0]]);
  expect(useStore.getState().jumpNote).toBe('Jumped to T+00:40 · D3 → D12 · T039');
  expect(calls.seeks).toEqual([400]);
  // Nothing is selected before the seek lands: the card would show the tick before it.
  expect(useStore.getState().selection).toBeNull();
  await jumped;
  const s = useStore.getState();
  expect(s.selection).toEqual({ kind: 'track', origin: 3, seq: 0 });
  // A selection like any other: counted, so R10 flies it into sight if it lands off the visible stage.
  expect(s.selectSeq).toBe(seq + 1);
  expect(s.named?.drones).toEqual([12, 3]);
  // The operator's lens asks the drones nothing.
  expect(calls.views).toEqual([]);
});

test('a jump to a drop keeps the selection and names no drone; only the last jump asked selects and names', async () => {
  useStore.setState({ selection: { kind: 'drone', id: 4 } });
  await jumpTo(900);
  expect([useStore.getState().selection, useStore.getState().named]).toEqual([{ kind: 'drone', id: 4 }, null]);
  const first = jumpTo(400);
  const second = jumpTo(1400);
  await Promise.all([first, second]);
  expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 8, seq: 1 });
  expect(useStore.getState().named?.drones).toEqual([2, 8]);
  expect(useStore.getState().jumpNote).toBe('Jumped to T+02:20 · D8 → D2 · T040');
});

test('a seek that lands after its notice cleared still selects, but names no drone: the labels never outlive their words (H7)', async () => {
  const jumped = jumpTo(400);
  useStore.getState().showJump(null);
  await jumped;
  expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 3, seq: 0 });
  expect(useStore.getState().named).toBeNull();
});

test("under View as a jump selects only what the viewed drone knows, names only the drone itself, and its notice names no station number (design §5)", async () => {
  // D12 holds the handoff's track in its own picture: selected, the notice naming it by identity.
  const knows = transport([{ id: id(3, 0), confirmed: true }]);
  useStore.setState({ transport: knows.t, lens: 'view', viewDrone: 12 });
  await jumpTo(400);
  let s = useStore.getState();
  expect(s.jumpNote).toBe('Jumped to T+00:40 · D3 → D12 · D3·#0');
  expect(knows.calls.views).toEqual([12]);
  expect(s.selection).toEqual({ kind: 'track', origin: 3, seq: 0 });
  expect(s.named?.drones).toEqual([12]);
  // Poison: the station names T040 and D8 at 1400, which D12 neither holds nor is: the drone itself, and no name.
  await jumpTo(1400);
  s = useStore.getState();
  expect(s.jumpNote).toBe('Jumped to T+02:20 · D8 → D2 · D8·#1');
  expect(s.selection).toEqual({ kind: 'drone', id: 12 });
  expect(s.named).toBeNull();
  // A track it holds only tentatively is not its own picture's (the View-as card's rule).
  const tentative = transport([{ id: id(3, 0), confirmed: false }]);
  useStore.setState({ transport: tentative.t, selection: null });
  await jumpTo(400);
  expect(useStore.getState().selection).toEqual({ kind: 'drone', id: 12 });
});

test('a lens switch while the view query is out selects nothing: the answer belongs to the lens that asked', async () => {
  const { t } = transport();
  const asked: number[] = [];
  let answer = () => {};
  t.query = ((_kind: 'view', drone: number) => {
    asked.push(drone);
    const known = { view: { id: drone, tick: 400, tracks: [{ id: id(3, 0), confirmed: true }] }, coverage: new Uint16Array(0) } as unknown as DroneViewResult;
    return new Promise<DroneViewResult>((resolve) => (answer = () => resolve(known)));
  }) as SimTransport['query'];
  useStore.setState({ transport: t, lens: 'view', viewDrone: 12 });
  const jumped = jumpTo(400);
  // Landed, its view asked; then the operator goes back to the picture before the answer comes.
  await vi.waitFor(() => expect(asked).toEqual([12]));
  useStore.getState().setLens('picture');
  answer();
  await jumped;
  expect(useStore.getState().selection).toBeNull();
});

test('a jump asked while another lands takes over: the first selects and names nothing, though it landed on its tick', async () => {
  const { t } = transport();
  const land = t.seek.bind(t);
  let release = () => {};
  let hold = false;
  t.seek = (tick: number) => (hold ? new Promise<void>((resolve) => (release = () => resolve(land(tick)))) : land(tick));
  useStore.setState({ transport: t });
  const first = jumpTo(400);
  hold = true;
  const second = jumpTo(1400);
  await first;
  expect(useStore.getState().curr?.tick).toBe(400);
  expect([useStore.getState().selection, useStore.getState().named]).toEqual([null, null]);
  release();
  await second;
  expect(useStore.getState().selection).toEqual({ kind: 'track', origin: 8, seq: 1 });
  expect(useStore.getState().named?.drones).toEqual([2, 8]);
});

test("a selection the operator makes before the jump lands stands: the jump names its drones but selects nothing over it (Task 10 review m1)", async () => {
  const { t } = transport();
  const land = t.seek.bind(t);
  let release = () => {};
  t.seek = (tick: number) => new Promise<void>((resolve) => (release = () => resolve(land(tick))));
  useStore.setState({ transport: t });
  const jumped = jumpTo(400);
  useStore.getState().select({ kind: 'drone', id: 4 });
  release();
  await jumped;
  expect(useStore.getState().selection).toEqual({ kind: 'drone', id: 4 });
  expect(useStore.getState().named?.drones).toEqual([12, 3]);
});

test("under View as an answer for another tick than the jump's is no knowledge of it: the drone itself (Task 10 review m3)", async () => {
  const { t } = transport([{ id: id(3, 0), confirmed: true }]);
  const query = t.query.bind(t);
  t.query = (async (kind: 'view', drone: number) => {
    const r = (await query(kind, drone)) as DroneViewResult;
    return { ...r, view: { ...r.view, tick: r.view.tick - 1 } };
  }) as SimTransport['query'];
  useStore.setState({ transport: t, lens: 'view', viewDrone: 12 });
  await jumpTo(400);
  expect(useStore.getState().selection).toEqual({ kind: 'drone', id: 12 });
});

test('a jump to a drop opens its entry and frames its last position; under View as it does neither (the Lenses constraint)', async () => {
  const { flyTo } = await import('../scene/CameraRig');
  useStore.setState({ listPanel: 'tracks', alertFocus: null });
  await jumpTo(900);
  expect([useStore.getState().listPanel, useStore.getState().alertFocus]).toEqual(['alerts', 'lost:41:900']);
  expect(flyTo).toHaveBeenLastCalledWith({ kind: 'point', e: 1270, n: 645 });
  vi.mocked(flyTo).mockClear();
  useStore.setState({ lens: 'view', viewDrone: 12, listPanel: 'tracks', alertFocus: null, selection: { kind: 'drone', id: 12 } });
  await jumpTo(900);
  expect([useStore.getState().listPanel, useStore.getState().alertFocus, useStore.getState().lens]).toEqual(['tracks', null, 'view']);
  expect(flyTo).not.toHaveBeenCalled();
});

test('a jump to an area input opens the Orders panel and keeps it open, and frames the area; under View as it does neither (C16; openPanel)', async () => {
  const { flyTo } = await import('../scene/CameraRig');
  vi.mocked(flyTo).mockClear();
  const polygon = [
    { e: 400, n: 300 },
    { e: 900, n: 300 },
    { e: 900, n: 1100 },
  ];
  const area: SimEvent = { tick: 1600, kind: { OperatorInput: { AddWatchArea: { name: 'Ridge', priority: 2, polygon } } } };
  useStore.setState({ events: [...log, area], listPanel: 'tracks' });
  await jumpTo(1600);
  expect([useStore.getState().listPanel, useStore.getState().alertFocus]).toEqual(['orders', null]);
  expect(flyTo).toHaveBeenLastCalledWith({ kind: 'box', e0: 400, n0: 300, e1: 900, n1: 1100 });
  // Orders already open: a jump opens it, never collapses it (`openPanel`, not the rail's toggle).
  await jumpTo(1600);
  expect(useStore.getState().listPanel).toBe('orders');
  expect(flyTo).toHaveBeenCalledTimes(2);
  // A handoff opens nothing and flies nothing of the jump's own: R10 flies a selection into sight.
  vi.mocked(flyTo).mockClear();
  await jumpTo(400);
  expect([useStore.getState().listPanel, useStore.getState().alertFocus]).toEqual(['orders', null]);
  expect(flyTo).not.toHaveBeenCalled();
  // Under View as: no panel opened, no fly.
  useStore.setState({ lens: 'view', viewDrone: 12, listPanel: 'tracks', selection: { kind: 'drone', id: 12 } });
  await jumpTo(1600);
  expect([useStore.getState().listPanel, useStore.getState().lens]).toEqual(['tracks', 'view']);
  expect(flyTo).not.toHaveBeenCalled();
});

test('a jump that a later one takes over opens and flies nothing of its own', async () => {
  const { flyTo } = await import('../scene/CameraRig');
  vi.mocked(flyTo).mockClear();
  const { t } = transport();
  const land = t.seek.bind(t);
  let release = () => {};
  let hold = false;
  t.seek = (tick: number) => (hold ? new Promise<void>((resolve) => (release = () => resolve(land(tick)))) : land(tick));
  useStore.setState({ transport: t });
  // The drop's seek lands only after a jump to the handoff is asked: it opens no entry and frames nothing.
  hold = true;
  const first = jumpTo(900);
  hold = false;
  await jumpTo(400);
  release();
  await first;
  expect([useStore.getState().listPanel, useStore.getState().alertFocus]).toEqual(['tracks', null]);
  expect(flyTo).not.toHaveBeenCalled();
});
