import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { TerrainHeader } from '../transport/types';
import { outsideFace } from './glyphs';
import { gridText, gridTextShort, latLonShort, mgrs, readoutText, utmFrameOf, utmToLatLon } from './mgrs';

/** Valley of Fire's frame (`scenarios/tiles/valley-of-fire/tile.json`). */
const FRAME = { epsg: 32611, origin_easting: 717195, origin_northing: 4029385 };

/** A tile's header, as the worker passes it through: the JSON whole. */
const tile = (name: string) => JSON.parse(readFileSync(new URL(`../../../scenarios/tiles/${name}/tile.json`, import.meta.url), 'utf8')) as TerrainHeader;

describe('grid references (design §4.3 F12, TR2; build notes §5)', () => {
  test('the ground station at (5115, 5115) reads 11S QA 2231 3450, digits truncated to 10 m, never rounded', () => {
    expect([gridText(5115, 5115, FRAME, 'mgrs'), gridText(5124.9, 5114.9, FRAME, 'mgrs')]).toEqual(['11S QA 2231 3450', '11S QA 2231 3449']);
  });

  test('the whole context ring lies in zone 11, band S, square QA', () => {
    for (const [e, n] of [[-10225, -10225], [20455, -10225], [20455, 20455], [-10225, 20455]]) expect(gridText(e, n, FRAME, 'mgrs')).toMatch(/^11S QA \d{4} \d{4}$/);
  });

  test('the letters outside zone 11: an even zone, its S–Z columns and rows from F (USNG’s Washington Monument), and the 100 km squares’ edges (Task 6 review M4)', () => {
    expect(mgrs(323487, 4306483, 18, 38.889)).toBe('18S UJ 2348 0648');
    expect([mgrs(799999.99, 4099999.99, 11, 37), mgrs(800000, 4100000, 11, 37)]).toEqual(['11S QA 9999 9999', '11S RB 0000 0000']);
    expect(mgrs(899999, 1999999, 12, 18)).toBe('12Q ZE 9999 9999');
  });

  test('a position off the lettered grid reads a dash, never a letter that is not there (Task 6 review M2)', () => {
    // West and east of the eight columns, south of the equator, and a zone that is no zone.
    for (const [e, n, zone] of [[99_999, 4_000_000, 11], [900_000, 4_000_000, 11], [500_000, -1, 11], [500_000, 4_000_000, 11.5]]) {
      expect(mgrs(e, n, zone, 36), `${e} ${n} ${zone}`).toBe('—');
    }
    // What a frame outside UTM's range printed before its origins were checked: `11M undefinedundefined 0000 00-1`.
    expect(gridText(0, 0, { epsg: 32611, origin_easting: 0, origin_northing: -5 }, 'mgrs')).toBe('—');
  });

  test('the readout past the lettered grid: a dash for the reference, the elevation still read, and latitude and longitude still given (Task 7 review M5)', () => {
    // A tile whose east edge stands 1 m short of 900,000 m: its ring runs past the last column.
    const east = { ...FRAME, origin_easting: 900_000 - 10_230 - 1 };
    expect(readoutText(10_230 + 5_000, 5115, 612.4, east, 'mgrs')).toBe('— · 612 m MSL');
    // Near 900,000 m in zone 11, the zone's east side: about 112.5° W.
    expect(readoutText(10_230 + 5_000, 5115, 612.4, east, 'latlon')).toMatch(/^36\.\d{5}° N 112\.\d{5}° W · 612 m MSL$/);
    // Off the map, the dash alone.
    expect(readoutText(10_230 + 5_000, 5115, Number.NaN, east, 'mgrs')).toBe('—');
  });

  test("the inverse transverse Mercator matches GDAL's within 1e-8 degrees over the ring", () => {
    const ref = JSON.parse(readFileSync(new URL('./fixtures/utm-reference.json', import.meta.url), 'utf8')) as { epsg: number; points: { e: number; n: number; lat: number; lon: number }[] };
    expect([ref.epsg, ref.points.length]).toEqual([32611, 25]);
    for (const p of ref.points) {
      const got = utmToLatLon(FRAME.origin_easting + p.e, FRAME.origin_northing + p.n, 11);
      // The series reaches 1.3e-9 degrees; 1e-8 pins each of its terms (dropping the D⁶ latitude term costs 1.9e-8).
      expect(Math.abs(got.lat - p.lat), `lat at ${p.e}, ${p.n}`).toBeLessThan(1e-8);
      expect(Math.abs(got.lon - p.lon), `lon at ${p.e}, ${p.n}`).toBeLessThan(1e-8);
    }
  });

  test('the readout adds the elevation; latitude and longitude read to 1 m; off the map, a dash; all in Plex Mono', () => {
    const [mgrs, latlon] = [readoutText(5115, 5115, 612.4, FRAME, 'mgrs'), readoutText(5115, 5115, 612.4, FRAME, 'latlon')];
    expect(mgrs).toBe('11S QA 2231 3450 · 612 m MSL');
    expect(latlon).toMatch(/^36\.\d{5}° N 114\.\d{5}° W · 612 m MSL$/);
    expect(readoutText(0, 0, Number.NaN, FRAME, 'mgrs')).toBe('—');
    for (const text of [mgrs, latlon, '—']) expect(outsideFace(text, 'mono'), text).toEqual([]);
  });

  test('the readout names its datum, as the card does (`861 m MSL`): elevation above mean sea level (M1.5a carry)', () => {
    expect(readoutText(5115, 5115, 612.4, FRAME, 'mgrs')).toBe('11S QA 2231 3450 · 612 m MSL');
  });
});

describe('a tile with no place on the earth (pre-flight H4)', () => {
  test("Valley of Fire's header carries its UTM frame", () => {
    expect(utmFrameOf(tile('valley-of-fire'))).toEqual(FRAME);
  });

  test('the synthetic test worlds carry a provenance with no UTM frame in it: none', () => {
    for (const name of ['test-ridges', 'ridge-handoff', 'crossing', 'straight-road']) {
      const header = tile(name);
      // The header does carry a provenance, the generator's: a readout that took any provenance for a frame would fail here.
      expect(header.provenance, name).toEqual({ generator: 'skein_engine::testworld' });
      expect(utmFrameOf(header), name).toBeNull();
    }
  });

  test('a frame is a northern UTM zone and two origins that put the whole tile on the lettered grid, or none', () => {
    const base = tile('valley-of-fire');
    const withProvenance = (provenance: unknown) => ({ ...base, provenance }) as TerrainHeader;
    const bad = [
      undefined,
      null,
      'EPSG:32611',
      { ...FRAME, epsg: '32611' },
      { ...FRAME, epsg: 32711 }, // south
      { ...FRAME, epsg: 32600 },
      { ...FRAME, epsg: 32661 },
      { ...FRAME, epsg: 32611.5 },
      { ...FRAME, epsg: 4326 },
      { epsg: 32611, origin_easting: 717195 },
      { ...FRAME, origin_easting: Number.NaN },
      { ...FRAME, origin_northing: Number.POSITIVE_INFINITY },
      { ...FRAME, origin_northing: '4029385' },
      // Outside UTM's lettered range (Task 6 review M2): the tile's whole extent, 10,230 m a side, lies in eastings from
      // 100,000 to 900,000 m and northings from the equator to 84° N (9,330,000 m).
      { ...FRAME, origin_easting: 0, origin_northing: -5 },
      { ...FRAME, origin_easting: 99_999 },
      { ...FRAME, origin_easting: 900_000 - 10_230 },
      { ...FRAME, origin_northing: -1 },
      { ...FRAME, origin_northing: 9_330_000 - 10_230 },
    ];
    for (const p of bad) expect(utmFrameOf(withProvenance(p)), JSON.stringify(p) ?? String(p)).toBeNull();
    // The range's own edges are in it.
    for (const edge of [{ ...FRAME, origin_easting: 100_000 }, { ...FRAME, origin_easting: 900_000 - 10_230 - 1 }, { ...FRAME, origin_northing: 0 }, { ...FRAME, origin_northing: 9_330_000 - 10_230 - 1 }]) {
      expect(utmFrameOf(withProvenance(edge)), JSON.stringify(edge)).toEqual(edge);
    }
    // Only the frame's three numbers come back, whatever else the provenance names.
    expect(utmFrameOf(withProvenance({ ...FRAME, elevation: 'USGS 3DEP' }))).toEqual(FRAME);
  });

  test('its readout gives the ground in metres east and north of the south-west corner, with the elevation, in Plex Mono', () => {
    const local = readoutText(1270.9, 645.2, 612.4, null, 'mgrs');
    // In metres, each figure with its unit, so it cannot be read as a grid reference cut short (Task 6 review M7).
    expect(local).toBe('E 1270 m N 645 m · 612 m MSL');
    // No grid reference to switch to: the format asks for none.
    expect(readoutText(1270.9, 645.2, 612.4, null, 'latlon')).toBe(local);
    expect(readoutText(1270.9, 645.2, Number.NaN, null, 'mgrs')).toBe('—');
    expect(outsideFace(local, 'mono')).toEqual([]);
  });
});

describe("a position in a row's room: a lost row's facts (C7; Task 8 review m-3)", () => {
  test('latitude and longitude to four places, each hemisphere letter against its figure, 20 characters at most on any hemisphere', () => {
    expect(latLonShort(36.4195312, -114.5161549)).toBe('36.4195°N 114.5162°W');
    expect(latLonShort(-33.8688, 151.2093)).toBe('33.8688°S 151.2093°E');
    // The widest form there is: two-digit latitude, three-digit longitude.
    expect(latLonShort(-89.99999, -179.99999)).toBe('90.0000°S 180.0000°W');
    for (const [lat, lon] of [[0, 0], [-89.99999, -179.99999], [45.12345, 99.5]]) expect(latLonShort(lat, lon).length).toBeLessThanOrEqual(20);
  });

  test('MGRS keeps its 10 m form, which already fits; latitude and longitude shorten; both draw in Plex Mono', () => {
    expect(gridTextShort(5115, 5115, FRAME, 'mgrs')).toBe(gridText(5115, 5115, FRAME, 'mgrs'));
    const full = gridText(5115, 5115, FRAME, 'latlon');
    const short = gridTextShort(5115, 5115, FRAME, 'latlon');
    expect(short).toMatch(/^\d{1,2}\.\d{4}°[NS] \d{1,3}\.\d{4}°[EW]$/);
    // The same point: each figure within half a unit of its fourth place of the full one's (about 6 m).
    const nums = (t: string) => [...t.matchAll(/[\d.]+/g)].map((m) => Number(m[0]));
    expect(nums(short).map((x, i) => Math.abs(x - nums(full)[i]) <= 0.00006)).toEqual([true, true]);
    expect(outsideFace(short, 'mono')).toEqual([]);
  });
});
