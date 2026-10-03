import { describe, expect, test } from 'vitest';
import { type FrameCache, newFrameCache } from '../scene/frameCache';
import { holdersOf } from '../scene/holders';
import { droneCell, trackCell } from '../scene/symbolGeometry';
import { ACTIVITY_CODE, DRONE, DRONE_STRIDE, FLEET_STRIDE, TRACK, TRACK_STRIDE, VEHICLE_STRIDE } from '../transport/frame';
import type { SimEvent } from '../transport/types';
import { heldTracks, unheldTracks } from './hudMath';
import { type ListModel, areaModel, droneModel, focusAfter, stepRows, trackModel } from './lists';

/** A display frame of `tracks` (each a frame row), custody `links` and truth `vehicles`. */
function cache(tracks: number[][], links: number[][] = [], vehicles: number[][] = []): FrameCache {
  const c = newFrameCache();
  tracks.forEach((t, i) => c.tracks.set(t, i * TRACK_STRIDE));
  vehicles.forEach((v, i) => c.vehicles.set(v, i * VEHICLE_STRIDE));
  Object.assign(c, { trackCount: tracks.length, vehicleCount: vehicles.length, links: new Float32Array(links.flat()) });
  return c;
}

/** The fleet picture's rows (`FLEET_STRIDE` each), their heights above the ground, and the drones' activity codes by id from 1. */
function setFleet(c: FrameCache, fleet: number[][], agl: number[], activity: number[]): void {
  fleet.forEach((f, i) => c.fleet.set(f, i * FLEET_STRIDE));
  activity.forEach((a, i) => (c.drones[i * DRONE_STRIDE + DRONE.activity] = a));
  c.fleetAgl.set(agl);
  Object.assign(c, { fleetCount: fleet.length, droneCount: activity.length });
}

/** A track row: (origin, seq), its station number, `age` s since measured, and its slots. */
function track(origin: number, seq: number, number: number, age: number, slots = 1): number[] {
  const r = new Array<number>(TRACK_STRIDE).fill(0);
  Object.assign(r, { [TRACK.origin]: origin, [TRACK.seq]: seq, [TRACK.number]: number, [TRACK.age]: age, [TRACK.slots]: slots });
  return r;
}

const index = { first: new Map([[1, 0], [2, 995], [3, 0], [4, 0], [5, 0]]), identities: new Map() };
const tracks = [track(1, 0, 1, 1), track(1, 1, 2, 0.5), track(2, 0, 3, 3), track(2, 1, 4, 1, 2), track(3, 0, 5, 12)];
const links = [[5, 1, 0, 0], [6, 2, 1, 0], [7, 3, 0, 0]];

describe('the Tracks list (design §4.8, F23; R7)', () => {
  test('groups by the landed state: needs attention, held, not yet held; rows by number, with a note for the missing', () => {
    const m = trackModel(cache(tracks, links), 1000, 10, index, 'picture', null, 7);
    expect(m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status} ${r.aside}`)])).toEqual([
      ['Needs attention', ['T003 unheld 3 s', 'T004 1 of 2 · D6 1 s', 'T005 stale 0:12 12 s']],
      ['Held', ['T001 held · D5 1 s']],
      ['Not yet held', ['T002 unheld 0 s']],
    ]);
    expect(m.note).toBe('At least 2 declared vehicles have no track');
    expect(m.groups[0].rows[0].select).toEqual({ kind: 'track', origin: 2, seq: 0 });
  });

  test("Truth adds the evaluator's column and the vehicles not in the picture, which fly to the ghost (F37)", () => {
    const vehicles = [[10, 20, 0, 0, 1, 0], [30, 40, 0, 0, -1, -1]];
    const m = trackModel(cache(tracks, links, vehicles), 1000, 10, index, 'truth', null, 7);
    expect(m.groups.find((g) => g.title === 'Held')!.rows[0].truth).toBe('V1');
    expect(m.groups.find((g) => g.title === 'Needs attention')!.rows[0].truth).toBe('—');
    const absent = m.groups.find((g) => g.title === 'Not in the picture')!.rows[0];
    expect([absent.name, absent.status, absent.select, absent.go]).toEqual(['V2', 'not in picture', null, { kind: 'point', e: 30, n: 40 }]);
  });

  test('the arrows step through the rows that select, clamped at the ends (F3)', () => {
    const rows = trackModel(cache(tracks, links), 1000, 10, index, 'picture', null, 7).groups.flatMap((g) => g.rows);
    expect(stepRows(rows, 'track:2.0', 'ArrowDown')?.name).toBe('T004');
    expect([stepRows(rows, 'track:2.0', 'ArrowUp')?.name, stepRows(rows, null, 'End')?.name, stepRows(rows, null, 'x')]).toEqual(['T003', 'T002', null]);
  });

  test("View as lists the drone's own tracks by its own names, and who it knows claims them (F37)", () => {
    const m = trackModel(cache([track(12, 28, 0, 2)], [[30, 12, 28, 0]]), 1000, 10, index, 'view', 12, 7);
    expect(m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status}`)])).toEqual([['Known to D12', ['D12·#28 claimed by D30']]]);
    expect(m.note).toBeNull();
  });

  test("View as orders the drone's own tracks by origin, then sequence, as numbers: D2 before D12, #3 before #28 (review m-5)", () => {
    const m = trackModel(cache([track(2, 20, 0, 1), track(12, 3, 0, 1), track(12, 28, 0, 1)]), 1000, 10, index, 'view', 12, 7);
    expect(m.groups[0].rows.map((r) => r.name)).toEqual(['D2·#20', 'D12·#3', 'D12·#28']);
  });

  test('a track only a handover reaches is held, as the map and the HUD count it: in Held, named by the drone handing over (review I-1)', () => {
    // T010 (27, 0): D40 hands it over, and no custodian holds it yet (make-before-break: D40 still watches).
    const m = trackModel(cache([track(27, 0, 10, 1)], [[40, 27, 0, 1]]), 1000, 10, { ...index, first: new Map([[10, 0]]) }, 'picture', null, 1);
    expect(m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status}`)])).toEqual([['Held', ['T010 handing over · D40']]]);
    const row = m.groups[0].rows[0];
    // Its glyph is the map's: the held frame, with no attention triangle.
    expect([row.icon, row.attention]).toEqual([{ cell: trackCell({ held: true, high: false, mark: false }), ink: 1 }, false]);
  });

  test('custodians alone count against the slots: one custodian and a handover of 2 slots is short; a handover alone of 2 slots is held (the engine rule; M1.5b Task 4 review I-1)', () => {
    // T006 (4, 0): D5 holds it and D8 hands it over; T007 (4, 1): only D9 reaches it, handing it over. Both of 2 slots.
    const c = cache([track(4, 0, 6, 1, 2), track(4, 1, 7, 1, 2)], [[5, 4, 0, 0], [8, 4, 0, 1], [9, 4, 1, 1]]);
    const m = trackModel(c, 1000, 10, { ...index, first: new Map([[6, 0], [7, 0]]) }, 'picture', null, 2);
    expect(m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status}`)])).toEqual([
      ['Needs attention', ['T006 1 of 2 · D5']],
      ['Held', ['T007 handing over · D9']],
    ]);
  });

  test("the list's held and unheld tracks are the HUD's, on the same frame: one holder rule (review I-1)", () => {
    // The fixture's tracks, a sixth that only a handover reaches, and a link to a track not in the picture.
    const all = [...tracks, track(4, 0, 6, 2)];
    const c = cache(all, [...links, [40, 4, 0, 1], [9, 9, 9, 0]]);
    const m = trackModel(c, 1000, 10, { ...index, first: new Map([...index.first, [6, 0]]) }, 'picture', null, 7);
    const rows = m.groups.flatMap((g) => g.rows);
    const frame = { tracks: c.tracks.subarray(0, all.length * TRACK_STRIDE), links: c.links };
    // The list orders its rows by group, the HUD by identity: compared in identity order.
    const unheld = rows
      .filter((r) => r.status === 'unheld')
      .map((r) => r.select as { origin: number; seq: number })
      .map(({ origin, seq }) => ({ origin, seq }))
      .sort((a, b) => a.origin - b.origin || a.seq - b.seq);
    expect(unheld).toEqual(unheldTracks(frame.tracks, frame.links));
    expect(rows.length - unheld.length).toBe(heldTracks(frame.tracks, frame.links));
    expect(rows.filter((r) => r.status === 'unheld').length).toBe(2);
  });

  test('a track the log has numbered nothing yet, unheld, is not yet held: no first tick says how long (review m-10)', () => {
    const m = trackModel(cache([track(7, 1, 0, 2)]), 1000, 10, index, 'picture', null, 1);
    expect(m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status}`)])).toEqual([['Not yet held', ['D7·#1 unheld']]]);
  });
});

describe('the keyboard focus across a list that changes under it (review I-2)', () => {
  test('stays on its row wherever the row now stands; a row gone hands it to the row now in its place, else to none', () => {
    const keys = ['track:3', 'track:4', 'track:1', 'track:2'];
    expect(focusAfter(keys, 'track:1', 0)).toBe('track:1');
    expect(focusAfter(keys, 'track:9', 1)).toBe('track:4');
    expect(focusAfter(keys, 'track:9', 7)).toBe('track:2');
    expect(focusAfter([], 'track:9', 0)).toBeNull();
  });
});

describe('the Drones and Areas lists (design §4.8, F23)', () => {
  const rowsOf = (m: ListModel) => m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status} ${r.aside}`)]);

  test('drones by what needs the operator, then custody, searching, idle; each with its task and height', () => {
    const c = cache([track(2, 0, 3, 1)], [[1, 2, 0, 0]]);
    setFleet(c, [[1, 100, 100, 400, 0.2], [2, 900, 900, 400, 0.2], [3, 50, 50, 300, 0.2]], [250, 180, 0], [ACTIVITY_CODE.Custody, ACTIVITY_CODE.Search, ACTIVITY_CODE.Idle]);
    const guard: SimEvent = { tick: 950, kind: { ClearanceGuard: { drone: 2 } } };
    const m = droneModel(c, [guard], 1000, 10);
    expect(rowsOf(m)).toEqual([
      ['Needs attention', ['D2 guard 5 s ago · searching 180 m']],
      ['Custody', ['D1 holding T003 250 m']],
      ['Idle', ['D3 idle 0 m']],
    ]);
    expect(m.count).toBe(3);
    // A row selects its drone, whose card opens on its WHY, and flies to it; its mark is the map's, in the friendly token.
    const d1 = m.groups[1].rows[0];
    expect([d1.select, d1.go, d1.icon, d1.mono, d1.attention]).toEqual([{ kind: 'drone', id: 1 }, { kind: 'selection' }, { cell: droneCell('custody'), ink: 'friendly' }, true, false]);
    expect(m.groups[0].rows[0].attention).toBe(true);
    // A guard 60 s back no longer counts, nor one after the tick shown (a seek back).
    expect(droneModel(c, [{ ...guard, tick: 400 }], 1000, 10).groups[0].title).toBe('Custody');
    expect(droneModel(c, [{ ...guard, tick: 1010 }], 1000, 10).groups[0].title).toBe('Custody');
  });

  test("a drone's task names the track its link reaches by the one holder rule (holders.ts): held, handed over, or unnumbered", () => {
    // D1 holds T003 and D4 hands it over (make-before-break); D5 holds (7, 2), which the station has not numbered yet.
    const c = cache([track(2, 0, 3, 1), track(7, 2, 0, 1)], [[1, 2, 0, 0], [4, 2, 0, 1], [5, 7, 2, 0]]);
    const code = ACTIVITY_CODE;
    setFleet(c, [[1, 0, 0, 400, 0], [4, 0, 0, 400, 0], [5, 0, 0, 400, 0]], [200, 210, 220], [code.Custody, code.Idle, code.Idle, code.Handover, code.Custody]);
    const m = droneModel(c, [], 1000, 10);
    expect(rowsOf(m)).toEqual([['Custody', ['D1 holding T003 200 m', 'D4 handing over T003 210 m', 'D5 holding D7·#2 220 m']]]);
    expect(m.groups[0].rows[1].icon).toEqual({ cell: droneCell('handover'), ink: 'friendly' });
    // The map, the HUD and the Tracks list read the same links: each drone is among its track's holders.
    expect([holdersOf(c.links, 2, 0), holdersOf(c.links, 7, 2)]).toEqual([{ custody: [1], handover: [4] }, { custody: [5], handover: [] }]);
  });

  test("areas: the operator's newest first, then the scenario's, with their rank, the drones inside, and a box to fly to", () => {
    const c = cache([]);
    setFleet(c, [[1, 150, 150, 400, 0], [2, 900, 900, 400, 0]], [0, 0], [0, 0]);
    const square = (name: string, priority: number, x: number) => ({ name, priority, polygon: [{ e: x, n: 0 }, { e: x + 300, n: 0 }, { e: x + 300, n: 300 }, { e: x, n: 300 }] });
    const m = areaModel([{ area: square('Valley', 1, 0), state: 'scenario' }, { area: square('Ridge watch', 2, 0), state: 'applied' }, { area: square('Wash', 2, 600), state: 'pending' }], c);
    expect(rowsOf(m)).toEqual([
      ['Operator', ['Wash pending 0 inside', 'Ridge watch P1 1 inside']],
      ['Scenario', ['Valley P2 1 inside']],
    ]);
    expect(m.count).toBe(3);
    // An area selects nothing: its row flies to frame it. Its swatch is the map's outline: its weight, dashed while pending.
    const [wash, valley] = [m.groups[0].rows[0], m.groups[1].rows[0]];
    expect([valley.select, valley.go, valley.icon, valley.mono]).toEqual([null, { kind: 'box', e0: 0, n0: 0, e1: 300, n1: 300 }, { weight: 1, pending: false }, false]);
    expect(wash.icon).toEqual({ weight: 2, pending: true });
  });
});
