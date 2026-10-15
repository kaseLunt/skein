import { describe, expect, test } from 'vitest';
import { MIN_MPP } from '../scene/controls';
import { flightScale } from '../scene/flight';
import { newFrameCache } from '../scene/frameCache';
import { FLEET_STRIDE, type Frame } from '../transport/frame';
import { frameShows, newAreaFigures, stepAreaFigures } from './areaFigures';
import { countText, frameGivesLanding, frameGivesRows, goRow, modelOf, placeholderOf, selectedKeyOf, titleOf } from './ListPanel';
import type { ListRow } from './lists';

const at = (tick: number) => ({ tick }) as Frame;
const FRAME = { epsg: 32611, origin_easting: 717195, origin_northing: 4029385 };
/** Valley of Fire's exercise area, the tile, ENU m (`exerciseArea`). */
const AREA = { e0: 0, n0: 0, e1: 10230, n1: 10230 };

test("the search's placeholder leads with a verb, so it reads as a hint and not a value typed, and writes the forms the lens names things by: a station number never under View as (Task 13 review I-2; the Lenses constraint; Task 12c item 6)", () => {
  expect([placeholderOf('tracks', 'picture'), placeholderOf('tracks', 'truth')]).toEqual(['Find T039 or D12·#26', 'Find T039 or D12·#26']);
  expect(placeholderOf('tracks', 'view')).toBe('Find D12·#26');
  for (const lens of ['picture', 'truth', 'view'] as const) expect([placeholderOf('drones', lens), placeholderOf('areas', lens)]).toEqual(['Find D12', 'Find an area']);
});

test("the search's title names the forms it reads, a grid reference among them, following the lens: no station number under View as (E8; the Lenses constraint)", () => {
  const ref = '11S QA 2231 3450';
  expect([titleOf('tracks', 'picture', ref), titleOf('tracks', 'truth', ref)]).toEqual([
    'T039, D12·#26 or a grid reference such as 11S QA 2231 3450',
    'T039, D12·#26 or a grid reference such as 11S QA 2231 3450',
  ]);
  expect(titleOf('tracks', 'view', ref)).toBe('D12·#26 or a grid reference such as 11S QA 2231 3450');
  for (const lens of ['picture', 'truth', 'view'] as const)
    expect([titleOf('drones', lens, ref), titleOf('areas', lens, ref)]).toEqual(['D12 or a grid reference such as 11S QA 2231 3450', "An area's name or a grid reference such as 11S QA 2231 3450"]);
  // A tile with no UTM frame (a synthetic test world) reads no grid reference, and its title offers none.
  expect([titleOf('tracks', 'picture', null), titleOf('tracks', 'view', null), titleOf('drones', 'view', null), titleOf('areas', 'truth', null)]).toEqual([
    'T039 or D12·#26',
    'D12·#26',
    'D12',
    "An area's name",
  ]);
  for (const lens of ['picture', 'truth', 'view'] as const) for (const ref2 of [ref, null]) expect(/\bT\d{3}\b/.test(titleOf('tracks', lens, ref2)), `${lens} ${ref2}`).toBe(lens !== 'view');
});

test('a grid reference in the search offers Go to above the rows, a refused one says why, anything else adds nothing (E8)', () => {
  expect(goRow('2231 3450', FRAME, AREA)).toEqual({ label: 'Go to 11S QA 2231 3450', go: { kind: 'point', e: 5120, n: 5120 }, refused: null });
  expect(goRow('QB 2231 3450', FRAME, AREA)).toEqual({ label: '11S QB 2231 3450', go: null, refused: 'QB is off this map, which lies in 11S QA' });
  expect([goRow('T039', FRAME, AREA), goRow('', FRAME, AREA), goRow('2231 3450', null, AREA)]).toEqual([null, null, null]);
  // A kilometer square is framed; and digits that also find a track's number offer Go to too, its rows below (Review Focus 4).
  expect(goRow('2234', FRAME, AREA)).toEqual({ label: 'Go to 11S QA 22 34', go: { kind: 'box', e0: 4805, n0: 4615, e1: 5805, n1: 5615 }, refused: null });
  expect(goRow('2231 345', FRAME, AREA)).toEqual({ label: '2231 345', go: null, refused: 'a grid reference has as many easting digits as northing digits' });
  // Off the exercise area, on the context ring the camera cannot centre: refused, the reference read back (Task 6 review I-1).
  expect(goRow('3764 3450', FRAME, AREA)).toEqual({ label: '11S QA 3764 3450', go: null, refused: 'outside the exercise area' });
});

test("Go to frames a 1 km or 10 km square with a margin and keeps the scale for a finer one: the fly's scale for each row's goal (E8; review m-4)", () => {
  // A 1600 × 900 stage with the card open: the inset 984 px wide and 664 tall, so a square's side fits the height.
  const stage = { mpp: 1.5, drone: true, insetW: 984, insetH: 664, fitMpp: 15.4, minMpp: MIN_MPP, maxMpp: 68.2 };
  const scale = (q: string) => flightScale(goRow(q, FRAME, AREA)!.go!, stage);
  expect(scale('22 34')).toBeCloseTo((1.25 * 1000) / 664, 9);
  expect(scale('2 3')).toBeCloseTo((1.25 * 10_000) / 664, 9);
  // A 100 m, 10 m or 1 m square: centred at the scale the operator chose.
  for (const q of ['223 345', '2231 3450', '22310 34500']) expect(scale(q), q).toBe(1.5);
});

describe('the list after a seek or a jump (final review m-2)', () => {
  test("reads its rows again once the display frame shows what the store shows: its lens, the drone it views, the latest frame's tick", () => {
    const c = { lens: 'picture' as const, viewDrone: null, tick: 3100 };
    expect(frameShows(c, { lens: 'picture', viewDrone: null, curr: at(3100) })).toBe(true);
    // A seek landed at tick 1: the display frame shows 3100 until the scene draws the landing.
    expect(frameShows(c, { lens: 'picture', viewDrone: null, curr: at(1) })).toBe(false);
    // Another lens's frame, another drone's, or no frame yet.
    expect(frameShows(c, { lens: 'view', viewDrone: 12, curr: at(3100) })).toBe(false);
    expect(frameShows({ ...c, lens: 'view', viewDrone: 5 }, { lens: 'view', viewDrone: 12, curr: at(3100) })).toBe(false);
    expect(frameShows(c, { lens: 'picture', viewDrone: null, curr: null })).toBe(false);
  });

  test("names the selected row once a read holds it, so the scroll that brings it into view waits for its row (notes §4.1)", () => {
    const row = (key: string, origin: number, seq: number) => ({ key, select: { kind: 'track', origin, seq } }) as ListRow;
    const selected = { kind: 'track' as const, origin: 12, seq: 26 };
    // The read before the jump has no row for the track it selects; the next one does.
    expect(selectedKeyOf([row('track:3', 4, 1)], selected)).toBeNull();
    expect(selectedKeyOf([row('track:3', 4, 1), row('track:39', 12, 26)], selected)).toBe('track:39');
    // A row that selects nothing (Truth's ghost) is never the selected one; nor is any row with nothing selected.
    expect(selectedKeyOf([{ key: 'vehicle:1', select: null } as ListRow], selected)).toBeNull();
    expect(selectedKeyOf([row('track:39', 12, 26)], null)).toBeNull();
  });

  test("the selected row is the one holding the selection's station number, whatever identity it holds; under View as, whose rows number nothing, its identity's (F38)", () => {
    const row = (number: number | null, origin: number, seq: number) => ({ key: number ? `track:${number}` : `own:${origin}.${seq}`, select: { kind: 'track', origin, seq }, number }) as ListRow;
    // Cut Off seed 1: T014 selected at the head (D1·#13); in [3966, 4204) its row is D25·#5's; before 3,299 D1·#13 is T006.
    const t014 = { kind: 'track' as const, origin: 1, seq: 13, number: 14 };
    expect(selectedKeyOf([row(3, 5, 2), row(14, 25, 5)], t014)).toBe('track:14');
    expect(selectedKeyOf([row(6, 1, 13), row(3, 5, 2)], t014)).toBeNull();
    expect(selectedKeyOf([row(null, 1, 13)], t014, true)).toBe('own:1.13');
  });
});

// Task 12e saw `Known to D39` stand empty after the switch to View as until the list's next 1 Hz read: the first frame drawn
// for the lens holds no answer yet (its tracks and fleet are the viewed drone's, from its query), and the list read it.
test("under View as the lists read their rows from the first frame that holds the viewed drone's answer, after a switch or a landing, never from one drawn before it: an empty frame there is none yet, not a drone that knows nothing (as the area figures, `figuresReady`; Task 12f)", () => {
  const view = { lens: 'view' as const, viewDrone: 39 };
  // The frame still the old lens's; drawn for View as with no answer yet (its fleet empty); then holding the answer.
  expect(frameGivesRows({ lens: 'picture', viewDrone: null, fleetCount: 50 }, view)).toBe(false);
  expect(frameGivesRows({ lens: 'view', viewDrone: 39, fleetCount: 0 }, view)).toBe(false);
  expect(frameGivesRows({ lens: 'view', viewDrone: 39, fleetCount: 1 }, view)).toBe(true);
  // Another viewed drone's frame.
  expect(frameGivesRows({ lens: 'view', viewDrone: 21, fleetCount: 1 }, view)).toBe(false);
  // Outside View as the frame drawn for the lens gives them, its fleet empty or not; another lens's never.
  const picture = { lens: 'picture' as const, viewDrone: null };
  expect(frameGivesRows({ lens: 'picture', viewDrone: null, fleetCount: 0 }, picture)).toBe(true);
  expect(frameGivesRows({ lens: 'truth', viewDrone: null, fleetCount: 50 }, picture)).toBe(false);
  // A landing under View as: the frame drawn for the landed tick before the answer for it (the store dropped the old one with
  // the old tick) gives no rows; the one that holds it does; a frame of the old tick never.
  const landed = { ...view, curr: at(1800) };
  expect(frameGivesLanding({ lens: 'view', viewDrone: 39, tick: 1800, fleetCount: 0 }, landed)).toBe(false);
  expect(frameGivesLanding({ lens: 'view', viewDrone: 39, tick: 1800, fleetCount: 1 }, landed)).toBe(true);
  expect(frameGivesLanding({ lens: 'view', viewDrone: 39, tick: 3100, fleetCount: 1 }, landed)).toBe(false);
  // Outside View as, the frame that shows the landed tick, as before (the final review's m-2).
  expect(frameGivesLanding({ lens: 'picture', viewDrone: null, tick: 1800, fleetCount: 0 }, { ...picture, curr: at(1800) })).toBe(true);
});

test("the Areas rows are the figures the label layer published (`areaFigures`): each row's area, status and count from them, never from the stage's areas or the frame read now, so a row and its area's label show one figure and one status (Task 12d fix I1)", () => {
  const square = (name: string, e: number, priority: number) => ({ name, priority, polygon: [{ e: e - 10, n: -10 }, { e: e + 10, n: -10 }, { e: e + 10, n: 10 }, { e: e - 10, n: 10 }] });
  const shown = [{ area: square('Valley', 0, 1), state: 'scenario' as const }, { area: square('Wash', 600, 2), state: 'pending' as const }];
  const fleet = new Float32Array(2 * FLEET_STRIDE);
  fleet.set([1, 0, 0, 0, 0], 0);
  fleet.set([2, 1, 1, 0, 0], FLEET_STRIDE);
  const figures = newAreaFigures();
  stepAreaFigures(figures, true, shown, 'picture:null', null, 0, fleet, 2);
  // The session names no area and the frame read now holds no drone: the rows are the published figures' all the same.
  const s = { lens: 'picture' as const, viewDrone: null, events: [], pending: [], viewResult: null, curr: null, acks: new Map<string, number>() };
  const m = modelOf('areas', s, { tickHz: 10, vehicles: 0, scenario: { areas: [] } }, newFrameCache(), figures);
  expect(m.groups.map((g) => [g.title, g.rows.map((r) => `${r.name} ${r.status} ${r.aside}`)])).toEqual([
    ['Operator', ['Wash pending 0 inside']],
    ['Scenario', ['Valley P2 2 inside']],
  ]);
});

describe("the list's header count (design §4.8)", () => {
  test('counts the tracks a search found: a ghost or a lost row is no track, so the count never passes the tracks (Task 6 review m-8)', () => {
    // Two tracks, three losses and a Truth ghost, as a search for `T0` leaves them.
    const rows = ['track:3', 'track:4', 'lost:41:400', 'lost:42:410', 'lost:43:420', 'vehicle:2'].map((key) => ({ key }) as ListRow);
    expect([countText(rows, 2, 'T0'), countText(rows, 2, ' '), countText(rows.slice(2), 2, 'T04')]).toEqual(['2 of 2', '2', '0 of 2']);
  });
});
