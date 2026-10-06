import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { TARGET_REACH } from '../scene/controls';
import type { TerrainHeader } from '../transport/types';
import { exampleRef, exerciseArea, parseGridRef } from './gridRef';
import { gridText, utmFrameOf } from './mgrs';

const FRAME = { epsg: 32611, origin_easting: 717195, origin_northing: 4029385 };
/** Valley of Fire's exercise area, the tile, ENU m: the region the app reads references in (Task 6 review I-1). */
const AREA = { e0: 0, n0: 0, e1: 10230, n1: 10230 };

test("a full reference reads to its square's centre in ENU m: the ground station's own reads back beside it (notes §5)", () => {
  // 11S QA 2231 3450: easting 722,310, northing 4,034,500, a 10 m square; its centre 5 m in, at ENU (5120, 5120).
  expect(parseGridRef('11S QA 2231 3450', FRAME, AREA)).toEqual({ kind: 'point', e: 5120, n: 5120, precisionM: 10, text: '11S QA 2231 3450' });
});

test('the short forms read the same, case and spaces aside, the zone, its band and the square taken from the map where left out (Review Focus 4)', () => {
  for (const q of ['qa 2231 3450', 'QA22313450', '2231 3450', '22313450', ' 11s  qa  2231  3450 ', '11 QA 2231 3450', '11qa22313450'])
    expect(parseGridRef(q, FRAME, AREA), q).toMatchObject({ kind: 'point', e: 5120, n: 5120, precisionM: 10, text: '11S QA 2231 3450' });
  // A short run of digits after the square is a reference, never text: 10 km and 1 km (review m-3).
  expect(parseGridRef('QA23', FRAME, AREA)).toMatchObject({ kind: 'box', e0: 2805, n0: 615, precisionM: 10000, text: '11S QA 2 3' });
  expect(parseGridRef('qa2234', FRAME, AREA)).toMatchObject({ kind: 'box', e0: 4805, n0: 4615, precisionM: 1000, text: '11S QA 22 34' });
});

test('precision follows the digits: 100 m and 1 m center their square; 1 km and 10 km frame it (E8)', () => {
  expect(parseGridRef('QA 223 345', FRAME, AREA)).toEqual({ kind: 'point', e: 5155, n: 5165, precisionM: 100, text: '11S QA 223 345' });
  expect(parseGridRef('22310 34500', FRAME, AREA)).toEqual({ kind: 'point', e: 5115.5, n: 5115.5, precisionM: 1, text: '11S QA 22310 34500' });
  expect(parseGridRef('22 34', FRAME, AREA)).toEqual({ kind: 'box', e0: 4805, n0: 4615, e1: 5805, n1: 5615, precisionM: 1000, text: '11S QA 22 34' });
  expect(parseGridRef('2 3', FRAME, AREA)).toEqual({ kind: 'box', e0: 2805, n0: 615, e1: 12805, n1: 10615, precisionM: 10000, text: '11S QA 2 3' });
});

test('the row letter takes the 2,000 km band nearest the map, never the one 2,000 km south', () => {
  expect(parseGridRef('QA 0000 0000', FRAME, { e0: -20000, n0: -40000, e1: 20000, n1: 20000 })).toMatchObject({ kind: 'point', n: 4000005 - 4029385 });
});

test("the 100 km square's easting and northing are the map's floored, on a map in its square's upper half too (review m-3)", () => {
  // The same square, its origin 50 km further east and north: rounding would take the next square's 800,000 and 4,100,000.
  const upper = { epsg: 32611, origin_easting: 767195, origin_northing: 4079385 };
  expect(parseGridRef('11S QA 7231 8450', upper, AREA)).toEqual({ kind: 'point', e: 5120, n: 5120, precisionM: 10, text: '11S QA 7231 8450' });
});

test("a reference off this map, or malformed, is refused with why; a string that is no reference is not one (Review Focus 4)", () => {
  expect(parseGridRef('11S QB 2231 3450', FRAME, AREA)).toEqual({ refused: 'QB is off this map, which lies in 11S QA', text: '11S QB 2231 3450' });
  // Another column, the row letter the map's own; another band, the zone the map's own (review m-3).
  expect(parseGridRef('PA 2231 3450', FRAME, AREA)).toEqual({ refused: 'PA is off this map, which lies in 11S QA', text: '11S PA 2231 3450' });
  expect(parseGridRef('11T QA 2231 3450', FRAME, AREA)).toEqual({ refused: 'zone 11T is off this map, which lies in 11S', text: '11T QA 2231 3450' });
  expect(parseGridRef('12S QA 2231 3450', FRAME, AREA)).toEqual({ refused: 'zone 12S is off this map, which lies in 11S', text: '12S QA 2231 3450' });
  // A zone without its band is read with the map's band, so another zone is refused, never missed.
  expect(parseGridRef('12 QA 2231 3450', FRAME, AREA)).toEqual({ refused: 'zone 12S is off this map, which lies in 11S', text: '12 QA 2231 3450' });
  expect(parseGridRef('QA 2231 345', FRAME, AREA)).toEqual({ refused: 'a grid reference has as many easting digits as northing digits', text: 'QA 2231 345' });
  expect(parseGridRef('QA 0000 0000', FRAME, AREA)).toEqual({ refused: 'outside the exercise area', text: '11S QA 0000 0000' });
  for (const q of ['T039', 'D12 #26', '12.26', 'ridge watch', '039', '', 'QA']) expect(parseGridRef(q, FRAME, AREA), q).toBeNull();
  // Digits alone that are also a track's number: a reference too, read or refused, and the list shows its rows below (E8).
  expect(parseGridRef('2234', FRAME, AREA)).toMatchObject({ kind: 'box', e0: 4805, n0: 4615, precisionM: 1000, text: '11S QA 22 34' });
  expect(parseGridRef('1230', FRAME, AREA)).toEqual({ refused: 'its centre is outside the exercise area', text: '11S QA 12 30' });
});

test('malformed digits are refused in the operator\'s own words before any square is named, so no reading of them is shown (review m-1)', () => {
  expect(parseGridRef('QB 2231345', FRAME, AREA)).toEqual({ refused: 'a grid reference has as many easting digits as northing digits', text: 'QB 2231345' });
  expect(parseGridRef('NE 1', FRAME, AREA)).toEqual({ refused: 'a grid reference has as many easting digits as northing digits', text: 'NE 1' });
  expect(parseGridRef('12S QA 223100 345000', FRAME, AREA)).toEqual({ refused: 'a grid reference has at most five easting and five northing digits', text: '12S QA 223100 345000' });
});

test('an odd count of digits run together is refused, never split unevenly and read; nor is a figure finer than 1 m read (Review Focus 4)', () => {
  // Seven digits with no space: no even split, so neither 223 1345 nor 2231 345 is read.
  expect(parseGridRef('2231345', FRAME, AREA)).toEqual({ refused: 'a grid reference has as many easting digits as northing digits', text: '2231345' });
  expect(parseGridRef('qa2231345', FRAME, AREA)).toEqual({ refused: 'a grid reference has as many easting digits as northing digits', text: 'qa2231345' });
  // Six figures a side would name a tenth of a meter, which MGRS does not write: refused with that why, spaced or not.
  for (const q of ['223100 345000', '223100345000'])
    expect(parseGridRef(q, FRAME, AREA), q).toEqual({ refused: 'a grid reference has at most five easting and five northing digits', text: q });
});

test('a zone with no 100 km square is refused with why, never left to the search as text (review m-2)', () => {
  for (const q of ['11S 2231 3450', '11s22313450', '11 2231 3450', '12T 22 34'])
    expect(parseGridRef(q, FRAME, AREA), q).toEqual({ refused: 'a grid reference names its 100 km square', text: q });
  // Two runs of digits are a reference in the map's square; a zone's digits alone, or with a letter no band has, no reference.
  expect(parseGridRef('11 22', FRAME, AREA)).toMatchObject({ refused: 'its centre is outside the exercise area' });
  for (const q of ['11S', '11I 2231 3450', '5k ridge']) expect(parseGridRef(q, FRAME, AREA), q).toBeNull();
});

test("the search's example is the exercise area's centre to 10 m, a reference it reads back to that square", () => {
  expect(exampleRef(FRAME, AREA)).toBe('11S QA 2231 3450');
  expect(parseGridRef(exampleRef(FRAME, AREA), FRAME, AREA)).toMatchObject({ kind: 'point', e: 5120, n: 5120 });
});

test("only the exercise area is read, by a square's centre: its corner squares are read, the squares past it and the context ring's refused (Task 6 review I-1)", () => {
  // The tile's corners are its corner 10 m squares' centres: 11S QA 1719 2938 at ENU (0, 0), 2742 3961 at (10230, 10230).
  expect(parseGridRef('1719 2938', FRAME, AREA)).toMatchObject({ kind: 'point', e: 0, n: 0 });
  expect(parseGridRef('2742 3961', FRAME, AREA)).toMatchObject({ kind: 'point', e: 10230, n: 10230 });
  for (const q of ['2743 3961', '2742 3962', '1718 2938', '1719 2937']) expect(parseGridRef(q, FRAME, AREA), q).toEqual({ refused: 'outside the exercise area', text: `11S QA ${q}` });
  // On the context ring, which the camera's focus cannot reach (`TARGET_REACH`): its east edge's last square, and its south-west corner's.
  for (const q of ['3764 3450', '0697 1917']) expect(parseGridRef(q, FRAME, AREA), q).toEqual({ refused: 'outside the exercise area', text: `11S QA ${q}` });
  // A 1 km square is read when its centre is inside, refused with that why when it is not. Each refusal prints the reference
  // read back, so a short form shows the zone and square it was read in (malformed digits, a zone with no square and another
  // zone keep the operator's own words, as `parseGridRef`'s comment says).
  expect(parseGridRef('26 39', FRAME, AREA)).toMatchObject({ kind: 'box', e0: 8805, n0: 9615 });
  expect(parseGridRef('27 39', FRAME, AREA)).toEqual({ refused: 'its centre is outside the exercise area', text: '11S QA 27 39' });
  expect(parseGridRef('qa2739', FRAME, AREA)).toEqual({ refused: 'its centre is outside the exercise area', text: '11S QA 27 39' });
});

/** Every committed tile with a UTM frame, by its directory's name. */
function utmTiles(): [string, TerrainHeader][] {
  const dir = fileURLToPath(new URL('../../../scenarios/tiles/', import.meta.url));
  return readdirSync(dir)
    .map((name): [string, TerrainHeader] => [name, JSON.parse(readFileSync(join(dir, name, 'tile.json'), 'utf8')) as TerrainHeader])
    .filter(([, h]) => utmFrameOf(h) !== null);
}

test("every committed tile's exercise area lies in one zone, one band and one 100 km square, and within the camera's reach: what the parser assumes (review m-8)", () => {
  const tiles = utmTiles();
  expect(tiles.map(([name]) => name)).toContain('valley-of-fire');
  for (const [name, h] of tiles) {
    const [frame, a] = [utmFrameOf(h)!, exerciseArea(h)];
    const corners = [[a.e0, a.n0], [a.e1, a.n0], [a.e0, a.n1], [a.e1, a.n1]].map(([e, n]) => gridText(e, n, frame, 'mgrs').split(' ').slice(0, 2).join(' '));
    expect(new Set(corners).size, `${name}: ${corners.join(', ')}`).toBe(1);
    // The camera's focus reaches `TARGET_REACH` of the tile's longer side from its centre (`controls.ts`, OD41 D5).
    expect(Math.hypot((a.e1 - a.e0) / 2, (a.n1 - a.n0) / 2), name).toBeLessThan(TARGET_REACH * Math.max(a.e1 - a.e0, a.n1 - a.n0));
  }
  expect(exerciseArea(tiles.find(([name]) => name === 'valley-of-fire')![1])).toEqual(AREA);
});
