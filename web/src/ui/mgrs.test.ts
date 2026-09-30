import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { TerrainHeader } from '../transport/types';
import { outsideFace } from './glyphs';
import { gridText, readoutText, utmFrameOf, utmToLatLon } from './mgrs';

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

  test("the inverse transverse Mercator matches GDAL's within 1e-6 degrees over the ring", () => {
    const ref = JSON.parse(readFileSync(new URL('./fixtures/utm-reference.json', import.meta.url), 'utf8')) as { epsg: number; points: { e: number; n: number; lat: number; lon: number }[] };
    expect([ref.epsg, ref.points.length]).toEqual([32611, 25]);
    for (const p of ref.points) {
      const got = utmToLatLon(FRAME.origin_easting + p.e, FRAME.origin_northing + p.n, 11);
      expect(Math.abs(got.lat - p.lat), `lat at ${p.e}, ${p.n}`).toBeLessThan(1e-6);
      expect(Math.abs(got.lon - p.lon), `lon at ${p.e}, ${p.n}`).toBeLessThan(1e-6);
    }
  });

  test('the readout adds the elevation; latitude and longitude read to 1 m; off the map, a dash; all in Plex Mono', () => {
    const [mgrs, latlon] = [readoutText(5115, 5115, 612.4, FRAME, 'mgrs'), readoutText(5115, 5115, 612.4, FRAME, 'latlon')];
    expect(mgrs).toBe('11S QA 2231 3450 · 612 m');
    expect(latlon).toMatch(/^36\.\d{5}° N 114\.\d{5}° W · 612 m$/);
    expect(readoutText(0, 0, Number.NaN, FRAME, 'mgrs')).toBe('—');
    for (const text of [mgrs, latlon, '—']) expect(outsideFace(text, 'mono'), text).toEqual([]);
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

  test('a frame is a northern UTM zone and two finite origins, or none', () => {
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
    ];
    for (const p of bad) expect(utmFrameOf(withProvenance(p)), JSON.stringify(p) ?? String(p)).toBeNull();
    // Only the frame's three numbers come back, whatever else the provenance names.
    expect(utmFrameOf(withProvenance({ ...FRAME, elevation: 'USGS 3DEP' }))).toEqual(FRAME);
  });

  test('its readout gives the ground in metres east and north of the south-west corner, with the elevation, in Plex Mono', () => {
    const local = readoutText(1270.9, 645.2, 612.4, null, 'mgrs');
    expect(local).toBe('E 1270 N 645 · 612 m');
    // No grid reference to switch to: the format asks for none.
    expect(readoutText(1270.9, 645.2, 612.4, null, 'latlon')).toBe(local);
    expect(readoutText(1270.9, 645.2, Number.NaN, null, 'mgrs')).toBe('—');
    expect(outsideFace(local, 'mono')).toEqual([]);
  });
});
