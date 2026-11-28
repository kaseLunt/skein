import { describe, expect, test } from 'vitest';
import { lensContact } from '../scene/contact';
import { type FrameCache, newFrameCache } from '../scene/frameCache';
import { holdersOf } from '../scene/holders';
import { cellOf, droneCell, trackCell } from '../scene/symbolGeometry';
import type { Lens } from '../state/store';
import { ACTIVITY_CODE, CONTACT_STRIDE, FLEET_STRIDE, TRACK, TRACK_STRIDE, VEHICLE_STRIDE } from '../transport/frame';
import type { SimEvent, SimEventKind } from '../transport/types';
import { alertLog } from './alerts';
import { insideCounts } from './areaFigures';
import { heldTracks, unheldTracks } from './hudMath';
import { type ListModel, NO_POSITION, TRACK_AGE_TITLE, areaModel, droneModel, focusAfter, noPosition, stepRows, trackModel } from './lists';

/**
 * A display frame of `tracks` (each a frame row), custody `links` and truth `vehicles`. Its CONTACT rows and its MESH row
 * (`contact`, `contactCount`, `mesh`) are the frame cache's own, set by `setFleet` or by a test; MESH zeros until then.
 */
function cache(tracks: number[][], links: number[][] = [], vehicles: number[][] = []): FrameCache {
  const c = newFrameCache();
  tracks.forEach((t, i) => c.tracks.set(t, i * TRACK_STRIDE));
  vehicles.forEach((v, i) => c.vehicles.set(v, i * VEHICLE_STRIDE));
  Object.assign(c, { trackCount: tracks.length, vehicleCount: vehicles.length, links: new Float32Array(links.flat()) });
  return c;
}

/**
 * The fleet picture's rows (`FLEET_STRIDE` each), their heights above the ground, and each row's CONTACT row (the station's
 * knowledge: heard, no matched slot), its activity the code `activity` gives its drone, by id from 1.
 */
function setFleet(c: FrameCache, fleet: number[][], agl: number[], activity: number[]): void {
  fleet.forEach((f, i) => c.fleet.set(f, i * FLEET_STRIDE));
  fleet.forEach((f, i) => c.contact.set([f[0], 0, activity[f[0] - 1] ?? 0, -1, -1, 0, 0], i * CONTACT_STRIDE));
  c.fleetAgl.set(agl);
  Object.assign(c, { fleetCount: fleet.length, contactCount: fleet.length });
}

/** A track row: (origin, seq), its station number, `age` s since measured, and its slots. */
function track(origin: number, seq: number, number: number, age: number, slots = 1): number[] {
  const r = new Array<number>(TRACK_STRIDE).fill(0);
  Object.assign(r, { [TRACK.origin]: origin, [TRACK.seq]: seq, [TRACK.number]: number, [TRACK.age]: age, [TRACK.slots]: slots });
  return r;
}

const index = { identities: new Map() };
const tracks = [track(1, 0, 1, 1), track(1, 1, 2, 0.5), track(2, 0, 3, 3), track(2, 1, 4, 1, 2), track(3, 0, 5, 12)];
const links = [[5, 1, 0, 0], [6, 2, 1, 0], [7, 3, 0, 0]];

/** The log's custody and age events (as `alerts.test.ts` builds them): the alert derivation reads only their numbers. */
const T = { origin: 1, seq: 9 };
const ev = (tick: number, kind: SimEventKind): SimEvent => ({ tick, kind });
const short = (tick: number, number: number, held: number, slots = 2) => ev(tick, { CustodyShort: { track: T, number, held, slots } });
const stale = (tick: number, number: number) => ev(tick, { TrackStale: { track: T, number } });
const drop = (tick: number, number: number) => ev(tick, { TrackDropped: { track: T, number, last_measured: { e: 1270, n: 645, tick: tick - 300 }, neighbor: null } });
/** The alert log and acknowledgments `trackModel` reads, from `events`. */
const alerts = (events: SimEvent[] = [], acks = new Map<string, number>()) => ({ log: alertLog(events, 10), acks });
/** The fixture's log: T003 unheld and T004 short of its two slots since tick 0, and T002 unheld since 995, under 10 s at 1000. */
const fixtureLog = [short(0, 3, 0), short(0, 4, 1), short(995, 2, 0)];

describe('the Tracks list (design §4.8, F23; R7)', () => {
  test('groups by the landed state: needs attention, held, not yet held; rows by number, with a note for the missing', () => {
    const m = trackModel(cache(tracks, links), 1000, 10, index, 'picture', null, 7, alerts(fixtureLog));
    expect(m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status} ${r.aside}`)])).toEqual([
      ['Needs attention', ['T003 unheld 1:40 3 s', 'T004 1 of 2 · D6 1 s', 'T005 stale 0:12 12 s']],
      ['Held', ['T001 held · D5 1 s']],
      ['Not yet held', ['T002 unheld 0:00 0 s']],
    ]);
    expect(m.note).toBe('At least 2 declared vehicles have no track');
    expect(m.groups[0].rows[0].select).toEqual({ kind: 'track', origin: 2, seq: 0 });
  });

  // The third cold visitor never learned what the `0 s` ending every row measures (Task 12e): nothing on the row said so.
  test("each track row's age says what it measures on its tooltip, in the card's words: the time since the track was last measured; no other row's aside has one (Task 12e)", () => {
    const vehicles = [[30, 40, 0, 0, -1, -1]];
    const truth = trackModel(cache(tracks, links, vehicles), 1000, 10, index, 'truth', null, 7, alerts(fixtureLog)).groups.flatMap((g) => g.rows);
    const view = trackModel(cache([track(12, 28, 0, 2)], [[30, 12, 28, 0]]), 1000, 10, index, 'view', 12, 7, alerts()).groups.flatMap((g) => g.rows);
    expect(TRACK_AGE_TITLE).toBe('Time since last measured');
    expect([...truth, ...view].filter((r) => r.select !== null).map((r) => r.asideTitle)).toEqual([...truth, ...view].filter((r) => r.select !== null).map(() => TRACK_AGE_TITLE));
    // A vehicle not in the picture shows no age, and says nothing of one.
    expect(truth.filter((r) => r.select === null).map((r) => [r.aside, r.asideTitle])).toEqual([['', undefined]]);
  });

  test("Truth adds the evaluator's column and the vehicles not in the picture, which fly to the ghost (F37)", () => {
    const vehicles = [[10, 20, 0, 0, 1, 0], [30, 40, 0, 0, -1, -1]];
    const m = trackModel(cache(tracks, links, vehicles), 1000, 10, index, 'truth', null, 7, alerts(fixtureLog));
    expect(m.groups.find((g) => g.title === 'Held')!.rows[0].truth).toBe('V1');
    expect(m.groups.find((g) => g.title === 'Needs attention')!.rows[0].truth).toBe('—');
    const absent = m.groups.find((g) => g.title === 'Not in the picture')!.rows[0];
    expect([absent.name, absent.status, absent.select, absent.go]).toEqual(['V2', 'not in picture', null, { kind: 'point', e: 30, n: 40 }]);
    // The map's own mark for it: the untracked ghost's bold cell (design §4.5).
    expect(absent.icon).toEqual({ cell: cellOf('ghost-untracked'), ink: 'truth' });
  });

  test('the arrows step through the rows that select, clamped at the ends (F3)', () => {
    const rows = trackModel(cache(tracks, links), 1000, 10, index, 'picture', null, 7, alerts(fixtureLog)).groups.flatMap((g) => g.rows);
    expect(stepRows(rows, 'track:2.0', 'ArrowDown')?.name).toBe('T004');
    expect([stepRows(rows, 'track:2.0', 'ArrowUp')?.name, stepRows(rows, null, 'End')?.name, stepRows(rows, null, 'x')]).toEqual(['T003', 'T002', null]);
  });

  test("View as lists the drone's own tracks by its own names, and who it knows claims them (F37)", () => {
    const m = trackModel(cache([track(12, 28, 0, 2)], [[30, 12, 28, 0]]), 1000, 10, index, 'view', 12, 7, alerts());
    expect(m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status}`)])).toEqual([['Known to D12', ['D12·#28 claimed by D30']]]);
    expect(m.note).toBe("Drone's own track ids (D12·#28 is drone 12's #28)");
    expect(trackModel(cache([]), 1000, 10, index, 'view', 12, 7, alerts()).note).toBeNull();
  });

  test("View as orders the drone's own tracks by origin, then sequence, as numbers: D2 before D12, #3 before #28 (review m-5)", () => {
    const m = trackModel(cache([track(2, 20, 0, 1), track(12, 3, 0, 1), track(12, 28, 0, 1)]), 1000, 10, index, 'view', 12, 7, alerts());
    expect(m.groups[0].rows.map((r) => r.name)).toEqual(['D2·#20', 'D12·#3', 'D12·#28']);
  });

  test('a track only a handover reaches is held, as the map and the HUD count it: in Held, named by the drone handing over (review I-1)', () => {
    // T010 (27, 0): D40 hands it over, and no custodian holds it yet (make-before-break: D40 still watches).
    const m = trackModel(cache([track(27, 0, 10, 1)], [[40, 27, 0, 1]]), 1000, 10, index, 'picture', null, 1, alerts());
    expect(m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status}`)])).toEqual([['Held', ['T010 handing over · D40']]]);
    const row = m.groups[0].rows[0];
    // Its glyph is the map's: the held frame, with no attention triangle.
    expect([row.icon, row.attention]).toEqual([{ cell: trackCell({ held: true, high: false, mark: false }), ink: 1 }, false]);
  });

  test('custodians alone count against the slots: one custodian and a handover of 2 slots is short; a handover alone of 2 slots is held (the engine rule; M1.5b Task 4 review I-1)', () => {
    // T006 (4, 0): D5 holds it and D8 hands it over; T007 (4, 1): only D9 reaches it, handing it over. Both of 2 slots.
    // The engine logged T006 short from tick 0, so its entry is open at 1000.
    const c = cache([track(4, 0, 6, 1, 2), track(4, 1, 7, 1, 2)], [[5, 4, 0, 0], [8, 4, 0, 1], [9, 4, 1, 1]]);
    const m = trackModel(c, 1000, 10, index, 'picture', null, 2, alerts([short(0, 6, 1)]));
    expect(m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status}`)])).toEqual([
      ['Needs attention', ['T006 1 of 2 · D5']],
      ['Held', ['T007 handing over · D9']],
    ]);
    // Its row carries the triangle the map draws for an open short entry (F44): held, fresh, and marked.
    expect(m.groups[0].rows[0].icon).toEqual({ cell: trackCell({ held: true, high: false, mark: true }), ink: 1 });
    // Short under 10 s, its entry not yet open: held, unmarked, in Held with its words (C5).
    const young = trackModel(c, 1000, 10, index, 'picture', null, 2, alerts([short(950, 6, 1)]));
    expect(young.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status}`)])).toEqual([['Held', ['T006 1 of 2 · D5', 'T007 handing over · D9']]]);
    expect(young.groups[0].rows[0].icon).toEqual({ cell: trackCell({ held: true, high: false, mark: false }), ink: 1 });
  });

  test('more custodians than slots is held, never short or a count past the slots: in Held, every custodian named (M1.5d Task 12a review M2)', () => {
    // T008 (27, 1) of one slot: D11 and D39, each holding its own track of the vehicle (Valley Watch seed 1, tick 4,000);
    // T009 (27, 2) of one slot: three custodians; T011 (28, 0) of two: three custodians and a drone handing over.
    const c = cache([track(27, 1, 8, 1), track(27, 2, 9, 1), track(28, 0, 11, 1, 2)], [[11, 27, 1, 0], [39, 27, 1, 0], [12, 27, 2, 0], [13, 27, 2, 0], [14, 27, 2, 0], [21, 28, 0, 0], [22, 28, 0, 0], [23, 28, 0, 0], [24, 28, 0, 1]]);
    const m = trackModel(c, 1000, 10, index, 'picture', null, 3, alerts());
    expect(m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status}`)])).toEqual([['Held', ['T008 held · D11 D39', 'T009 held · D12 D13 D14', 'T011 held · D21 D22 D23']]]);
    expect(m.groups[0].rows.map((r) => [r.icon, r.attention])).toEqual(Array(3).fill([{ cell: trackCell({ held: true, high: false, mark: false }), ink: 1 }, false]));
  });

  test("the list's held and unheld tracks are the HUD's, on the same frame: one holder rule (review I-1)", () => {
    // The fixture's tracks, a sixth that only a handover reaches, and a link to a track not in the picture.
    const all = [...tracks, track(4, 0, 6, 2)];
    const c = cache(all, [...links, [40, 4, 0, 1], [9, 9, 9, 0]]);
    const m = trackModel(c, 1000, 10, index, 'picture', null, 7, alerts(fixtureLog));
    const rows = m.groups.flatMap((g) => g.rows);
    const frame = { tracks: c.tracks.subarray(0, all.length * TRACK_STRIDE), links: c.links };
    // The list orders its rows by group, the HUD by identity: compared in identity order.
    const unheld = rows
      .filter((r) => r.status.startsWith('unheld '))
      .map((r) => r.select as { origin: number; seq: number })
      .map(({ origin, seq }) => ({ origin, seq }))
      .sort((a, b) => a.origin - b.origin || a.seq - b.seq);
    expect(unheld).toEqual(unheldTracks(frame.tracks, frame.links));
    expect(rows.length - unheld.length).toBe(heldTracks(frame.tracks, frame.links));
    expect(rows.filter((r) => r.status.startsWith('unheld ')).length).toBe(2);
  });

  test('a track the log has numbered nothing yet, unheld, is not yet held: no entry opens for a track with no number (review m-10)', () => {
    const m = trackModel(cache([track(7, 1, 0, 2)]), 1000, 10, index, 'picture', null, 1, alerts());
    expect(m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status}`)])).toEqual([['Not yet held', ['D7·#1 unheld 0:00']]]);
  });

  test('Needs attention holds the tracks with an open entry and the unacknowledged losses; unheld under 10 s is Not yet held (F23; C5, C6)', () => {
    // T039 and T040, unheld, 3 s since measured; T041 held by D7, 12 s since measured.
    const c = cache([track(1, 39, 39, 3), track(1, 40, 40, 3), track(1, 41, 41, 12)], [[7, 1, 41, 0]]);
    const events = [short(2000, 39, 0), short(2095, 40, 0), stale(2000, 41), drop(2050, 44)];
    const m = trackModel(c, 2100, 10, index, 'picture', null, 4, alerts(events));
    expect(m.groups.map((g) => [g.id, g.rows.map((r) => `${r.name} ${r.status}`)])).toEqual([
      ['attention', ['T039 unheld 0:10', 'T041 stale 0:12', 'T044 lost 0:05']],
      ['young', ['T040 unheld 0:00']],
    ]);
    // The lost row: the map's hollow square in the alert ink, selecting nothing (the track is gone), flying to where it was
    // last measured.
    const lost = m.groups[0].rows[2];
    expect([lost.key, lost.select, lost.go, lost.icon, lost.attention, lost.number]).toEqual(['lost:44:2050', null, { kind: 'point', e: 1270, n: 645 }, { cell: cellOf('lost'), ink: 'alert' }, true, 44]);
    const acked = trackModel(c, 2100, 10, index, 'picture', null, 4, alerts(events, new Map([['lost:44:2050@2050', 2050]])));
    expect(acked.groups[0].rows.map((r) => r.name)).toEqual(['T039', 'T041']);
    // Truth shows the operator's losses too, beside its evaluator column (review m-7).
    const truth = trackModel(c, 2100, 10, index, 'truth', null, 4, alerts(events));
    expect(truth.groups[0].rows.map((r) => `${r.name} ${r.status}`)).toEqual(['T039 unheld 0:10', 'T041 stale 0:12', 'T044 lost 0:05']);
    // Short, then unheld: the row counts from the fall, as the entry's words do (`custodySince`; D8), not from the entry's start.
    const fell = trackModel(c, 2100, 10, index, 'picture', null, 4, alerts([short(2000, 39, 1), short(2090, 39, 0)]));
    expect(fell.groups[0].rows.map((r) => `${r.name} ${r.status}`)).toEqual(['T039 unheld 0:01', 'T041 stale 0:12']);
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
    // The guard's age in the lists' clock form, as `unheld 0:12` and `stale 0:12` read (Q6).
    expect(rowsOf(m)).toEqual([
      ['Needs attention', ['D2 guard 0:05 · searching 180 m AGL']],
      ['Custody', ['D1 holding T003 250 m AGL']],
      ['Idle', ['D3 idle 0 m AGL']],
    ]);
    expect(droneModel(c, [{ ...guard, tick: 409 }], 1000, 10).groups[0].rows[0].status).toBe('guard 0:59 · searching');
    expect(m.count).toBe(3);
    // A row selects its drone, whose card opens on its WHY, and flies to it; its mark is the map's, in the friendly token.
    const d1 = m.groups[1].rows[0];
    expect([d1.select, d1.go, d1.icon, d1.mono, d1.attention]).toEqual([{ kind: 'drone', id: 1 }, { kind: 'selection' }, { cell: droneCell('custody'), ink: 'friendly' }, true, false]);
    expect(m.groups[0].rows[0].attention).toBe(true);
    // A guard 60 s back no longer counts, nor one after the tick shown (a seek back).
    expect(droneModel(c, [{ ...guard, tick: 400 }], 1000, 10).groups[0].title).toBe('Custody');
    expect(droneModel(c, [{ ...guard, tick: 1010 }], 1000, 10).groups[0].title).toBe('Custody');
  });

  test('a degraded drone needs attention only as the sole heard custodian of a track; otherwise it keeps its state group and its status names the condition (M2 §9)', () => {
    const node = (id: number, jammed: boolean, deaf: boolean) => ({ id, noise_dbm: -88, measured_tick: 80, window_start_tick: 60, jammed, deaf, heard_station: 80, neighbors: [] });
    // D1 and D2 hold different tracks alone (jammed, deaf); D3 and D4 share a track (D3 jammed); D5 searches, jammed.
    const c = cache([track(1, 0, 1, 1), track(2, 0, 2, 1), track(3, 0, 3, 1)], [[1, 1, 0, 0], [2, 2, 0, 0], [3, 3, 0, 0], [4, 3, 0, 0]]);
    setFleet(c, [[1, 0, 0, 400, 0], [2, 0, 0, 400, 0], [3, 0, 0, 400, 0], [4, 0, 0, 400, 0], [5, 0, 0, 400, 0]], [200, 200, 200, 200, 200], [ACTIVITY_CODE.Custody, ACTIVITY_CODE.Custody, ACTIVITY_CODE.Custody, ACTIVITY_CODE.Custody, ACTIVITY_CODE.Patrol]);
    Object.assign(c, { radioNodes: [node(1, true, false), node(2, false, true), node(3, true, false), node(5, true, false)] });
    const m = droneModel(c, [], 1000, 10);
    expect(rowsOf(m)).toEqual([
      ['Needs attention', ['D1 JAMMED · holding T001 200 m AGL', 'D2 DEAF · holding T002 200 m AGL']],
      ['Custody', ['D3 JAMMED · holding T003 200 m AGL', 'D4 holding T003 200 m AGL']],
      ['Searching', ['D5 JAMMED · searching 200 m AGL']],
    ]);
    expect(m.groups.flatMap((g) => g.rows).map((r) => [r.name, r.attention])).toEqual([['D1', true], ['D2', true], ['D3', false], ['D4', false], ['D5', false]]);
  });

  test("a drone's task names the track its link reaches by the one holder rule (holders.ts): held, handed over, or unnumbered", () => {
    // D1 holds T003 and D4 hands it over (make-before-break); D5 holds (7, 2), which the station has not numbered yet.
    const c = cache([track(2, 0, 3, 1), track(7, 2, 0, 1)], [[1, 2, 0, 0], [4, 2, 0, 1], [5, 7, 2, 0]]);
    const code = ACTIVITY_CODE;
    setFleet(c, [[1, 0, 0, 400, 0], [4, 0, 0, 400, 0], [5, 0, 0, 400, 0]], [200, 210, 220], [code.Custody, code.Idle, code.Idle, code.Handover, code.Custody]);
    const m = droneModel(c, [], 1000, 10);
    expect(rowsOf(m)).toEqual([['Custody', ['D1 holding T003 200 m AGL', 'D4 handing over T003 210 m AGL', 'D5 holding D7·#2 220 m AGL']]]);
    expect(m.groups[0].rows[1].icon).toEqual({ cell: droneCell('handover'), ink: 'friendly' });
    // The map, the HUD and the Tracks list read the same links: each drone is among its track's holders.
    expect([holdersOf(c.links, 2, 0), holdersOf(c.links, 7, 2)]).toEqual([{ custody: [1], handover: [4] }, { custody: [5], handover: [] }]);
  });

  test('Out of contact comes first: each silent drone by group, how long since heard and what it was doing; then each drone never heard, NO REPORT, with nothing to fly to (OD28)', () => {
    const c = cache([]);
    setFleet(c, [[1, 100, 100, 400, 0.3], [2, 900, 900, 400, 42], [3, 950, 950, 300, 12]], [250, 250, 150], [0, 0, 0]);
    c.contact.set([1, 0, 3, -1, -1, 1, 0, 0, 2, 1, 3, -1, -1, 1, 2, 0, 3, 1, 2, -1, -1, 0, 2, 0]);
    c.contactCount = 3;
    c.mesh.set([1, 5, 1, 42, 2]);
    const m = droneModel(c, [], 1000, 10, 'picture');
    const out = m.groups[0];
    expect(out.title).toBe('Out of contact');
    // How long since heard and what it was doing then, in the present tense: the group's header says it is out of contact,
    // so the row's width goes to the age and the activity (the final review's F-6: `last 0:42 · was holding` cut short).
    expect(out.rows.map((r) => `${r.name} ${r.chip ?? r.status} ${r.attention}`)).toEqual(['D2 0:42 · holding true', 'D3 0:12 · searching false', 'D4 NO REPORT false', 'D5 NO REPORT false']);
    // The other two activity words, D2 handing over and D3 idle when last heard.
    c.contact.set([1, 0, 3, -1, -1, 1, 0, 0, 2, 1, 4, -1, -1, 1, 2, 0, 3, 1, 0, -1, -1, 0, 2, 0]);
    expect(droneModel(c, [], 1000, 10, 'picture').groups[0].rows.slice(0, 2).map((r) => r.status)).toEqual(['0:42 · handing over', '0:12 · idle']);
    c.contact.set([1, 0, 3, -1, -1, 1, 0, 0, 2, 1, 3, -1, -1, 1, 2, 0, 3, 1, 2, -1, -1, 0, 2, 0]);
    expect(out.rows.map((r) => r.icon)).toEqual([
      { cell: droneCell('custody', true), ink: 'friendly-silent' },
      { cell: droneCell('search', true), ink: 'friendly-silent' },
      { cell: droneCell('search', true), ink: 'friendly-silent' },
      { cell: droneCell('search', true), ink: 'friendly-silent' },
    ]);
    // A roster row rings nothing (no symbol, nor a place for the chevron to point to: Task 9 review m-3); a silent row rings
    // the symbol the station holds, as any drone row does.
    expect(out.rows.slice(2).map((r) => [r.go, r.flyNote, r.aside, r.select, r.hover])).toEqual([
      [null, NO_POSITION, '', { kind: 'drone', id: 4 }, undefined],
      [null, NO_POSITION, '', { kind: 'drone', id: 5 }, undefined],
    ]);
    expect(out.rows.slice(0, 2).map((r) => r.hover)).toEqual([{ kind: 'drone', id: 2 }, { kind: 'drone', id: 3 }]);
    expect(out.rows.slice(0, 2).every((r) => r.go !== null)).toBe(true);
    expect([m.count, m.note]).toEqual([5, null]);
  });

  test('silent drones are ordered by their display group, then id; amber from 30 s, as the Mesh readout is; under View as no NO REPORT row is listed', () => {
    const c = cache([]);
    setFleet(c, [[2, 900, 900, 400, 30], [3, 950, 950, 300, 29.9], [7, 100, 100, 400, 50]], [250, 150, 250], [0, 0, 0]);
    // D2 and D3 silent in the group labeled 2, D7 silent in the group labeled 7 listed after them though its row is first
    // here; D1, D4 to D6 and D8 never heard.
    c.contact.set([7, 1, 2, -1, -1, 0, 7, 0, 3, 1, 2, -1, -1, 0, 2, 0, 2, 1, 2, -1, -1, 0, 2, 0]);
    c.fleet.set([7, 100, 100, 400, 50, 3, 950, 950, 300, 29.9, 2, 900, 900, 400, 30]);
    c.mesh.set([0, 8, 2, 50, 2]);
    const out = droneModel(c, [], 1000, 10, 'picture').groups[0];
    expect(out.rows.map((r) => `${r.name} ${r.attention}`)).toEqual(['D2 true', 'D3 false', 'D7 true', 'D1 false', 'D4 false', 'D5 false', 'D6 false', 'D8 false']);
    // Under View as the display frame holds the viewed drone alone, heard (`updateViewFrame`), and the roster is the station's.
    // Its MESH row is zeros there; a station row is left in it here, so the lens rule alone keeps the roster out.
    const view = cache([]);
    setFleet(view, [[2, 900, 900, 400, 0]], [250], [0, 2]);
    view.mesh.set([0, 8, 2, 50, 2]);
    const viewed = droneModel(view, [], 1000, 10, 'view');
    expect([viewed.groups.flatMap((g) => g.rows).map((r) => r.chip ?? r.name), viewed.count]).toEqual([['D2'], 1]);
  });

  test("in a run's first contact time no drone is listed NO REPORT: MESH counts none silent yet (L-15)", () => {
    const c = cache([]);
    c.contactCount = 0;
    c.mesh.set([0, 5, 0, 0, 2]);
    const rows = droneModel(c, [], 5, 10, 'picture').groups.flatMap((g) => g.rows);
    expect(rows.filter((r) => r.chip === 'NO REPORT')).toEqual([]);
  });

  test('only a drone the station never heard has no position to center on, and only outside View as (OD28)', () => {
    const contact = new Float32Array([1, 0, 3, -1, -1, 1, 0, 0, 2, 1, 3, -1, -1, 1, 2, 0]);
    const at = (id: number, lens: Lens) => noPosition({ kind: 'drone', id }, lens, contact);
    expect([at(4, 'picture'), at(4, 'truth'), at(2, 'picture'), at(1, 'truth'), at(4, 'view'), noPosition(null, 'picture', contact)]).toEqual([true, true, false, false, false, false]);
    // The one contact-by-lens rule beneath it, the cards', the footprint's and the live query's: the station's outside
    // View as, `heard` under it (the viewed drone knows itself).
    expect([lensContact('picture', contact, 2), lensContact('truth', contact, 1), lensContact('picture', contact, 4), lensContact('view', contact, 2), lensContact('view', contact, 4)]).toEqual(['silent', 'heard', 'never', 'heard', 'heard']);
  });

  test("areas: the operator's newest first, then the scenario's, with their rank, the drones inside, and a box to fly to", () => {
    const c = cache([]);
    setFleet(c, [[1, 150, 150, 400, 0], [2, 900, 900, 400, 0]], [0, 0], [0, 0]);
    const square = (name: string, priority: number, x: number) => ({ name, priority, polygon: [{ e: x, n: 0 }, { e: x + 300, n: 0 }, { e: x + 300, n: 300 }, { e: x, n: 300 }] });
    const shown = [{ area: square('Valley', 1, 0), state: 'scenario' as const }, { area: square('Ridge watch', 2, 0), state: 'applied' as const }, { area: square('Wash', 2, 600), state: 'pending' as const }];
    // The drones inside each as the area figures' owner reads them from the display frame (Task 12d fix I1).
    const m = areaModel(shown, insideCounts(shown, c.fleet, c.fleetCount));
    expect(rowsOf(m)).toEqual([
      ['Operator', ['Wash pending 0 inside', 'Ridge watch P1 1 inside']],
      ['Scenario', ['Valley P2 1 inside']],
    ]);
    expect(m.count).toBe(3);
    // An area selects nothing: its row flies to frame it. Its swatch is the map's outline: its weight, dashed while pending.
    const [wash, valley] = [m.groups[0].rows[0], m.groups[1].rows[0]];
    expect([valley.select, valley.go, valley.icon, valley.mono]).toEqual([null, { kind: 'box', e0: 0, n0: 0, e1: 300, n1: 300 }, { weight: 1, pending: false }, false]);
    expect(wash.icon).toEqual({ weight: 2, pending: true });
    // None yet (Task 12e: under View as, before the frame holds the viewed drone's answer): each row's name and rank, and no
    // figure beside them, as its label shows none.
    expect(rowsOf(areaModel(shown, [null, null, null]))).toEqual([
      ['Operator', ['Wash pending ', 'Ridge watch P1 ']],
      ['Scenario', ['Valley P2 ']],
    ]);
  });
});

test('each row says what its hover rings: an entity its selection, a vehicle not in the picture its ghost, an area itself (E9; M1.5b m-9)', () => {
  // In Truth, with a declared vehicle no track holds (V2, the Truth-column test's), and the Areas test's areas.
  const vehicles = [[10, 20, 0, 0, 1, 0], [30, 40, 0, 0, -1, -1]];
  const tracksModel = trackModel(cache(tracks, links, vehicles), 1000, 10, index, 'truth', null, 7, alerts([short(0, 3, 0), short(0, 4, 1), drop(990, 9), short(995, 2, 0)]));
  const ghost = tracksModel.groups.find((g) => g.id === 'absent')!.rows[0];
  expect([ghost.select, ghost.hover]).toEqual([null, { kind: 'vehicle', v: Number(ghost.key.split(':')[1]) }]);
  expect(ghost.hover).toEqual({ kind: 'vehicle', v: 1 });
  const square = (name: string, priority: number, x: number) => ({ name, priority, polygon: [{ e: x, n: 0 }, { e: x + 300, n: 0 }, { e: x + 300, n: 300 }, { e: x, n: 300 }] });
  const areas = areaModel([{ area: square('Valley', 1, 0), state: 'scenario' }, { area: square('Ridge watch', 2, 0), state: 'applied' }], [0, 0]);
  const area = areas.groups[0].rows[0];
  expect(area.hover).toEqual({ kind: 'area', i: Number(area.key.split(':')[1]) });
  // Each area its own index among the areas drawn, which the map's outlines share (`stageAreas`): the newest operator's first.
  expect(areas.groups.flatMap((g) => g.rows.map((r) => r.hover))).toEqual([{ kind: 'area', i: 1 }, { kind: 'area', i: 0 }]);
  const held = tracksModel.groups.find((g) => g.id === 'held')!.rows[0];
  expect(held.hover).toEqual(held.select);
  // A drone row rings its drone; a lost track's row, which selects nothing and holds no symbol, rings nothing.
  const c = cache([]);
  setFleet(c, [[4, 0, 0, 400, 0]], [200], [0, 0, 0, 0]);
  const drone = droneModel(c, [], 1000, 10).groups[0].rows[0];
  expect(drone.hover).toEqual({ kind: 'drone', id: 4 });
  const lost = tracksModel.groups.find((g) => g.id === 'attention')!.rows.find((r) => r.key.startsWith('lost:'))!;
  expect([lost.select, lost.hover ?? null]).toEqual([null, null]);
});
