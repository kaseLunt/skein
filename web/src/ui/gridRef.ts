import type { Square } from '../scene/contextRing';
import { type UtmFrame, gridText, mgrs, utmToLatLon, utmZone } from './mgrs';

/*
 * Grid references an operator types (1472H §5.17.21.3.5; E8): `11S QA 2231 3450` and its short forms, read to the square
 * they name on this map. No library: the inverse of `mgrs` within the map's own 100 km square, which the whole context ring
 * lies in (notes §5). A reference names a square; Go to centers its middle, or frames a square of 1 km or more. Nothing is
 * marked on the map.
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

/** The square `query` names on this map, why it names none here, or null when `query` is not shaped like a reference. */
export function parseGridRef(query: string, frame: UtmFrame, ring: Square): GridRef | GridRefRefusal | null {
  const q = query.trim().replace(/\s+/g, ' ');
  const m = SHAPE.exec(q);
  if (!m) return null;
  const [, zoneDigits, bandLetter, col, row, a, b] = m;
  // Unspaced digits alone need four or more, so a track number typed with no T (`039`) is no reference.
  if (!col && b === '' && a.length < 4) return null;
  const digits = b === '' ? a : a + b;
  const zone = utmZone(frame.epsg);
  const { lat } = utmToLatLon(frame.origin_easting, frame.origin_northing, zone);
  const here = mgrs(frame.origin_easting, frame.origin_northing, zone, lat).split(' ');
  const [hereZone, hereSquare] = [here[0], here[1]];
  // A zone typed without its band takes the map's: the whole ring lies in one band (notes §5).
  const zoneText = zoneDigits ? `${Number(zoneDigits)}${(bandLetter ?? hereZone.slice(-1)).toUpperCase()}` : hereZone;
  const square = col ? `${col}${row}`.toUpperCase() : hereSquare;
  const half = (s: string) => (b === '' ? [s.slice(0, s.length / 2), s.slice(s.length / 2)] : [a, b]);
  const [de, dn] = half(digits);
  const text = `${zoneText} ${square} ${de} ${dn}`;
  if (zoneText !== hereZone) return { refused: `zone ${zoneText} is off this map, which lies in ${hereZone}`, text: q };
  if (square !== hereSquare) return { refused: `${square} is off this map, which lies in ${hereZone} ${hereSquare}`, text };
  if ((b === '' && digits.length % 2 === 1) || de.length !== dn.length) return { refused: 'a grid reference has as many easting digits as northing digits', text: q };
  // Five digits a side name a meter; MGRS writes nothing finer.
  if (de.length > 5) return { refused: 'a grid reference has at most five easting and five northing digits', text: q };
  const precisionM = 10 ** (5 - de.length);
  // The square's south-west corner: this square's 100 km easting and northing, from the map's own, plus the digits.
  const e100 = Math.floor(frame.origin_easting / 100_000) * 100_000;
  const n100 = Math.floor(frame.origin_northing / 100_000) * 100_000;
  const [ce, cn] = [e100 + Number(de) * precisionM - frame.origin_easting, n100 + Number(dn) * precisionM - frame.origin_northing];
  const inside = (e: number, n: number) => e >= ring.e0 && e <= ring.e1 && n >= ring.n0 && n <= ring.n1;
  if (!inside(ce + precisionM / 2, cn + precisionM / 2)) return { refused: 'outside the map', text };
  return precisionM >= 1000 ? { kind: 'box', e0: ce, n0: cn, e1: ce + precisionM, n1: cn + precisionM, precisionM, text } : { kind: 'point', e: ce + precisionM / 2, n: cn + precisionM / 2, precisionM, text };
}

/** The reference the search offers as its example: the map's own centre to 10 m, a square `parseGridRef` reads on this map. */
export function exampleRef(frame: UtmFrame, ring: Square): string {
  return gridText((ring.e0 + ring.e1) / 2, (ring.n0 + ring.n1) / 2, frame, 'mgrs');
}
