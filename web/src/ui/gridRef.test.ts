import { expect, test } from 'vitest';
import { exampleRef, parseGridRef } from './gridRef';

const FRAME = { epsg: 32611, origin_easting: 717195, origin_northing: 4029385 };
const RING = { e0: -10225, n0: -10225, e1: 20455, n1: 20455 };

test("a full reference reads to its square's centre in ENU m: the ground station's own reads back beside it (notes §5)", () => {
  // 11S QA 2231 3450: easting 722,310, northing 4,034,500, a 10 m square; its centre 5 m in, at ENU (5120, 5120).
  expect(parseGridRef('11S QA 2231 3450', FRAME, RING)).toEqual({ kind: 'point', e: 5120, n: 5120, precisionM: 10, text: '11S QA 2231 3450' });
});

test('the short forms read the same, case and spaces aside, the zone, its band and the square taken from the map where left out (Review Focus 4)', () => {
  for (const q of ['qa 2231 3450', 'QA22313450', '2231 3450', '22313450', ' 11s  qa  2231  3450 ', '11 QA 2231 3450', '11qa22313450'])
    expect(parseGridRef(q, FRAME, RING), q).toMatchObject({ kind: 'point', e: 5120, n: 5120, precisionM: 10, text: '11S QA 2231 3450' });
});

test('precision follows the digits: 100 m and 1 m center their square; 1 km and 10 km frame it (E8)', () => {
  expect(parseGridRef('QA 223 345', FRAME, RING)).toEqual({ kind: 'point', e: 5155, n: 5165, precisionM: 100, text: '11S QA 223 345' });
  expect(parseGridRef('22310 34500', FRAME, RING)).toEqual({ kind: 'point', e: 5115.5, n: 5115.5, precisionM: 1, text: '11S QA 22310 34500' });
  expect(parseGridRef('22 34', FRAME, RING)).toEqual({ kind: 'box', e0: 4805, n0: 4615, e1: 5805, n1: 5615, precisionM: 1000, text: '11S QA 22 34' });
  expect(parseGridRef('2 3', FRAME, RING)).toEqual({ kind: 'box', e0: 2805, n0: 615, e1: 12805, n1: 10615, precisionM: 10000, text: '11S QA 2 3' });
});

test('the row letter takes the 2,000 km band nearest the map, never the one 2,000 km south', () => {
  expect(parseGridRef('QA 0000 0000', FRAME, { e0: -20000, n0: -40000, e1: 20000, n1: 20000 })).toMatchObject({ kind: 'point', n: 4000005 - 4029385 });
});

test("a reference off this map, or malformed, is refused with why; a string that is no reference is not one (Review Focus 4)", () => {
  expect(parseGridRef('11S QB 2231 3450', FRAME, RING)).toEqual({ refused: 'QB is off this map, which lies in 11S QA', text: '11S QB 2231 3450' });
  expect(parseGridRef('12S QA 2231 3450', FRAME, RING)).toEqual({ refused: 'zone 12S is off this map, which lies in 11S', text: '12S QA 2231 3450' });
  // A zone without its band is read with the map's band, so another zone is refused, never missed.
  expect(parseGridRef('12 QA 2231 3450', FRAME, RING)).toEqual({ refused: 'zone 12S is off this map, which lies in 11S', text: '12 QA 2231 3450' });
  expect(parseGridRef('QA 2231 345', FRAME, RING)).toEqual({ refused: 'a grid reference has as many easting digits as northing digits', text: 'QA 2231 345' });
  expect(parseGridRef('QA 0000 0000', FRAME, RING)).toEqual({ refused: 'outside the map', text: '11S QA 0000 0000' });
  for (const q of ['T039', 'D12 #26', '12.26', 'ridge watch', '039', '', 'QA']) expect(parseGridRef(q, FRAME, RING), q).toBeNull();
  // Digits alone that are also a track's number: a reference too, and the list shows both (E8).
  expect(parseGridRef('1230', FRAME, RING)).toMatchObject({ kind: 'box', e0: -5195, n0: 615, precisionM: 1000, text: '11S QA 12 30' });
});

test('an odd count of digits run together is refused, never split unevenly and read; nor is a figure finer than 1 m read (Review Focus 4)', () => {
  // Seven digits with no space: no even split, so neither 223 1345 nor 2231 345 is read.
  expect(parseGridRef('2231345', FRAME, RING)).toEqual({ refused: 'a grid reference has as many easting digits as northing digits', text: '2231345' });
  expect(parseGridRef('qa2231345', FRAME, RING)).toEqual({ refused: 'a grid reference has as many easting digits as northing digits', text: 'qa2231345' });
  // Six figures a side would name a tenth of a meter, which MGRS does not write: refused with that why, spaced or not.
  for (const q of ['223100 345000', '223100345000'])
    expect(parseGridRef(q, FRAME, RING), q).toEqual({ refused: 'a grid reference has at most five easting and five northing digits', text: q });
});

test("the search's example is the map's own centre to 10 m, a reference it reads back to that square", () => {
  expect(exampleRef(FRAME, RING)).toBe('11S QA 2231 3450');
  expect(parseGridRef(exampleRef(FRAME, RING), FRAME, RING)).toMatchObject({ kind: 'point', e: 5120, n: 5120 });
});

test("a square counts as on the map by its centre: the ring's last 10 m squares are read, the first one past it is refused", () => {
  // The ring's east edge is ENU 20,455, easting 737,650: the square at 737,640 centres at 20,450, inside; 737,650's at 20,460.
  expect(parseGridRef('3764 3450', FRAME, RING)).toMatchObject({ kind: 'point', e: 20450, n: 5120 });
  expect(parseGridRef('3765 3450', FRAME, RING)).toEqual({ refused: 'outside the map', text: '11S QA 3765 3450' });
});
