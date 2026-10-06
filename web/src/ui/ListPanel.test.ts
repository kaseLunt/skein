import { describe, expect, test } from 'vitest';
import type { Frame } from '../transport/frame';
import { countText, frameShows, goRow, placeholderOf, selectedKeyOf, titleOf } from './ListPanel';
import type { ListRow } from './lists';

const at = (tick: number) => ({ tick }) as Frame;
const FRAME = { epsg: 32611, origin_easting: 717195, origin_northing: 4029385 };
const RING = { e0: -10225, n0: -10225, e1: 20455, n1: 20455 };

test("the search's placeholder writes the forms the lens names things by: a station number never under View as (Task 13 review I-2; the Lenses constraint)", () => {
  expect([placeholderOf('tracks', 'picture'), placeholderOf('tracks', 'truth')]).toEqual(['T039 or D12·#26', 'T039 or D12·#26']);
  expect(placeholderOf('tracks', 'view')).toBe('D12·#26');
  for (const lens of ['picture', 'truth', 'view'] as const) expect([placeholderOf('drones', lens), placeholderOf('areas', lens)]).toEqual(['D12', 'Name']);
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
  expect(goRow('2231 3450', FRAME, RING)).toEqual({ label: 'Go to 11S QA 2231 3450', go: { kind: 'point', e: 5120, n: 5120 }, refused: null });
  expect(goRow('QB 2231 3450', FRAME, RING)).toEqual({ label: '11S QB 2231 3450', go: null, refused: 'QB is off this map, which lies in 11S QA' });
  expect([goRow('T039', FRAME, RING), goRow('', FRAME, RING), goRow('2231 3450', null, RING)]).toEqual([null, null, null]);
  // A kilometer square is framed; and digits that also find a track's number offer Go to too, its rows below (Review Focus 4).
  expect(goRow('1230', FRAME, RING)).toEqual({ label: 'Go to 11S QA 12 30', go: { kind: 'box', e0: -5195, n0: 615, e1: -4195, n1: 1615 }, refused: null });
  expect(goRow('2231 345', FRAME, RING)).toEqual({ label: '2231 345', go: null, refused: 'a grid reference has as many easting digits as northing digits' });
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
});

describe("the list's header count (design §4.8)", () => {
  test('counts the tracks a search found: a ghost or a lost row is no track, so the count never passes the tracks (Task 6 review m-8)', () => {
    // Two tracks, three losses and a Truth ghost, as a search for `T0` leaves them.
    const rows = ['track:3', 'track:4', 'lost:41:400', 'lost:42:410', 'lost:43:420', 'vehicle:2'].map((key) => ({ key }) as ListRow);
    expect([countText(rows, 2, 'T0'), countText(rows, 2, ' '), countText(rows.slice(2), 2, 'T04')]).toEqual(['2 of 2', '2', '0 of 2']);
  });
});
