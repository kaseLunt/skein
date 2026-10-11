import type { Square } from '../scene/contextRing';
import type { TerrainHeader } from '../transport/types';
import { type UtmFrame, gridText, mgrs, utmToLatLon, utmZone } from './mgrs';

/*
 * Grid references an operator types (1472H §5.17.21.3.5; E8): `11S QA 2231 3450` and its short forms, read to the square
 * they name in the exercise area. No library: the inverse of `mgrs` within the map's own 100 km square, which the whole
 * exercise area lies in on every committed tile (`gridRef.test.ts`; notes §5). A reference names a square; Go to centers its
 * middle, or frames a square of 1 km or more. Nothing is marked on the map.
 *
 * Only the exercise area is read (the controller's ruling on Task 6 review I-1): the camera's focus stays within
 * `TARGET_REACH` of the tile's centre (OD41 D5), which holds the whole tile and not the context ring, so a square on the ring
 * would fly somewhere else. Near the tile's edge at a coarse scale the ring clamp (R5) can still stop a fly short of
 * centring its square; the square stays in view.
 */

export type GridRef =
  | { kind: 'point'; e: number; n: number; precisionM: number; text: string }
  | { kind: 'box'; e0: number; n0: number; e1: number; n1: number; precisionM: number; text: string };
export interface GridRefRefusal {
  refused: string;
  text: string;
}

// A zone's digits, with or without its band, only where a square's two letters follow (so `1230` stays digits alone).
const SHAPE = /^(?:(\d{1,2})([c-hj-np-x])?\s*(?=[a-hj-np-z][a-hj-np-v]))?(?:([a-hj-np-z])([a-hj-np-v]))?\s*(\d+)\s*(\d*)$/i;
// A zone with its band and then digits, or a zone and two runs of digits: a reference with no 100 km square (review m-2).
const NO_SQUARE = /^\d{1,2}(?:[c-hj-np-x]\s*\d+(?:\s*\d+)?|\s+\d+\s+\d+)$/i;

/** The exercise area, ENU m: the tile, the ground Go to reads references in, all of it within the camera's reach. */
export function exerciseArea(tile: Pick<TerrainHeader, 'cols' | 'rows' | 'cell_m'>): Square {
  return { e0: 0, n0: 0, e1: (tile.cols - 1) * tile.cell_m, n1: (tile.rows - 1) * tile.cell_m };
}

/**
 * The square `query` names in `area` (the exercise area, `exerciseArea`), why it names none there, or null when `query` is
 * not shaped like a reference. A well-formed reference to another square, or off the exercise area, is read back whole: the
 * map's zone and square where none were typed, and the digits as their pair. Malformed digits, a zone with no square and
 * another zone keep the operator's own words.
 */
export function parseGridRef(query: string, frame: UtmFrame, area: Square): GridRef | GridRefRefusal | null {
  const q = query.trim().replace(/\s+/g, ' ');
  const m = SHAPE.exec(q);
  if (!m) return NO_SQUARE.test(q) ? { refused: 'a grid reference names its 100 km square', text: q } : null;
  const [, zoneDigits, bandLetter, col, row, a, b] = m;
  // Unspaced digits alone need four or more, so a track number typed with no T (`039`) is no reference.
  if (!col && b === '' && a.length < 4) return null;
  // The digits first, so a reading is shown only of digits that form a pair (review m-1).
  const [de, dn] = b === '' ? [a.slice(0, a.length / 2), a.slice(a.length / 2)] : [a, b];
  if ((b === '' && a.length % 2 === 1) || de.length !== dn.length) return { refused: 'a grid reference has as many easting digits as northing digits', text: q };
  // Five digits a side name a meter; MGRS writes nothing finer.
  if (de.length > 5) return { refused: 'a grid reference has at most five easting and five northing digits', text: q };
  const zone = utmZone(frame.epsg);
  const { lat } = utmToLatLon(frame.origin_easting, frame.origin_northing, zone);
  const here = mgrs(frame.origin_easting, frame.origin_northing, zone, lat).split(' ');
  const [hereZone, hereSquare] = [here[0], here[1]];
  // A zone typed without its band takes the map's: the whole exercise area lies in one band (notes §5).
  const zoneText = zoneDigits ? `${Number(zoneDigits)}${(bandLetter ?? hereZone.slice(-1)).toUpperCase()}` : hereZone;
  const square = col ? `${col}${row}`.toUpperCase() : hereSquare;
  const text = `${zoneText} ${square} ${de} ${dn}`;
  if (zoneText !== hereZone) return { refused: `zone ${zoneText} is off this map, which lies in ${hereZone}`, text: q };
  if (square !== hereSquare) return { refused: `${square} is off this map, which lies in ${hereZone} ${hereSquare}`, text };
  const precisionM = 10 ** (5 - de.length);
  // The square's south-west corner: this square's 100 km easting and northing, from the map's own, plus the digits.
  const e100 = Math.floor(frame.origin_easting / 100_000) * 100_000;
  const n100 = Math.floor(frame.origin_northing / 100_000) * 100_000;
  const [ce, cn] = [e100 + Number(de) * precisionM - frame.origin_easting, n100 + Number(dn) * precisionM - frame.origin_northing];
  const box = precisionM >= 1000;
  const [me, mn] = [ce + precisionM / 2, cn + precisionM / 2];
  if (!(me >= area.e0 && me <= area.e1 && mn >= area.n0 && mn <= area.n1)) return { refused: box ? 'its centre is outside the exercise area' : 'outside the exercise area', text };
  return box ? { kind: 'box', e0: ce, n0: cn, e1: ce + precisionM, n1: cn + precisionM, precisionM, text } : { kind: 'point', e: me, n: mn, precisionM, text };
}

/** The reference the search offers as its example: the exercise area's centre to 10 m, a square `parseGridRef` reads. */
export function exampleRef(frame: UtmFrame, area: Square): string {
  return gridText((area.e0 + area.e1) / 2, (area.n0 + area.n1) / 2, frame, 'mgrs');
}
