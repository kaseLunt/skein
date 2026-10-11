import type { TerrainHeader, UtmProvenance } from '../transport/types';

/*
 * Grid references for the cursor readout and every coordinate the view shows (design §4.3 F12, TR2; build notes §5): MGRS
 * to 10 m, or latitude and longitude. No library: ENU is the UTM grid offset by the tile's origin, and the inverse
 * transverse Mercator is Snyder's series (USGS Professional Paper 1395, pp. 63–64), tested against GDAL.
 */

export type CoordFormat = 'mgrs' | 'latlon';
export type UtmFrame = Pick<UtmProvenance, 'epsg' | 'origin_easting' | 'origin_northing'>;

/** WGS 84, and UTM's scale on the central meridian. */
const [A, F, K0] = [6378137, 1 / 298.257223563, 0.9996];
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);
const DEG = 180 / Math.PI;

/** The northern UTM zones' EPSG codes: 32601 (zone 1) to 32660 (zone 60). */
const [UTM_NORTH_FIRST, UTM_NORTH_LAST] = [32601, 32660];
/**
 * The lettered grid, m: MGRS's eight 100 km columns span eastings from 100,000 up to 900,000, and the northern zones run
 * from the equator to 84° N, a northing of about 9,329,000.
 */
const [EASTING_MIN, EASTING_END, NORTHING_END] = [100_000, 900_000, 9_330_000];

/** The zone of a northern UTM EPSG code (326zz). */
export function utmZone(epsg: number): number {
  if (!(Number.isInteger(epsg) && epsg >= UTM_NORTH_FIRST && epsg <= UTM_NORTH_LAST)) throw new Error(`not a northern UTM zone: EPSG ${epsg}`);
  return epsg - 32600;
}

/**
 * A tile's UTM frame, or null when it has none (pre-flight H4). The tile file is read as JSON and never checked, and the
 * synthetic test worlds carry a provenance of their own (`{ generator }`), so the frame is taken only when its EPSG code
 * is a northern UTM zone and both origins are numbers that put the whole tile on the lettered grid.
 */
export function utmFrameOf(header: TerrainHeader): UtmFrame | null {
  const p: unknown = header.provenance;
  if (typeof p !== 'object' || p === null) return null;
  const { epsg, origin_easting, origin_northing } = p as Record<string, unknown>;
  if (typeof epsg !== 'number' || !Number.isInteger(epsg) || epsg < UTM_NORTH_FIRST || epsg > UTM_NORTH_LAST) return null;
  if (typeof origin_easting !== 'number' || !Number.isFinite(origin_easting)) return null;
  if (typeof origin_northing !== 'number' || !Number.isFinite(origin_northing)) return null;
  // The whole tile on the lettered grid (Task 6 review M2): a frame outside it would print letters that are not there.
  const [w, d] = [(header.cols - 1) * header.cell_m, (header.rows - 1) * header.cell_m];
  if (!(origin_easting >= EASTING_MIN && origin_easting + w < EASTING_END)) return null;
  if (!(origin_northing >= 0 && origin_northing + d < NORTHING_END)) return null;
  return { epsg, origin_easting, origin_northing };
}

/** Latitude and longitude, degrees, of a UTM easting and northing in `zone`, north. */
export function utmToLatLon(easting: number, northing: number, zone: number): { lat: number; lon: number } {
  const mu = northing / K0 / (A * (1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const [sin1, cos1, tan1] = [Math.sin(phi1), Math.cos(phi1), Math.tan(phi1)];
  const [c1, t1] = [EP2 * cos1 * cos1, tan1 * tan1];
  const n1 = A / Math.sqrt(1 - E2 * sin1 * sin1);
  const r1 = (A * (1 - E2)) / (1 - E2 * sin1 * sin1) ** 1.5;
  const d = (easting - 500000) / (n1 * K0);
  const lat = phi1 - ((n1 * tan1) / r1) * ((d * d) / 2 - ((5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * EP2) * d ** 4) / 24 + ((61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * EP2 - 3 * c1 * c1) * d ** 6) / 720);
  const lon = (d - ((1 + 2 * t1 + c1) * d ** 3) / 6 + ((5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * EP2 + 24 * t1 * t1) * d ** 5) / 120) / cos1;
  return { lat: lat * DEG, lon: -183 + 6 * zone + lon * DEG };
}

const BANDS = 'CDEFGHJKLMNPQRSTUVWX';
const COLUMNS = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'];
const ROWS = 'ABCDEFGHJKLMNPQRSTUV';

/**
 * MGRS to 10 m, `11S QA 2231 3450`, from a UTM position in `zone` at latitude `lat`: digits truncated, never rounded. A
 * dash for a position off the lettered grid (west or east of its columns, south of the equator), where a letter would
 * not be there (Task 6 review M2): past the ring of a tile near its range's edge, say.
 */
export function mgrs(easting: number, northing: number, zone: number, lat: number): string {
  const band = BANDS[Math.min(BANDS.length - 1, Math.max(0, Math.floor((lat + 80) / 8)))];
  const column = COLUMNS[(zone - 1) % 3]?.[Math.floor(easting / 100000) - 1];
  // Odd zones letter their rows from A at the equator; even zones from F.
  const row = northing >= 0 ? ROWS[(Math.floor(northing / 100000) + (zone % 2 === 0 ? 5 : 0)) % 20] : undefined;
  if (band === undefined || column === undefined || row === undefined) return '—';
  const digits = (v: number) => String(Math.floor(v / 10) % 10000).padStart(4, '0');
  return `${zone}${band} ${column}${row} ${digits(easting)} ${digits(northing)}`;
}

/** Latitude and longitude, degrees to five places (about 1 m): `36.43012° N 114.52011° W`. */
export function latLonText(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(5)}° ${lon >= 0 ? 'E' : 'W'}`;
}

/** A ground point (ENU m) as the view writes a coordinate (TR2). */
export function gridText(e: number, n: number, frame: UtmFrame, format: CoordFormat): string {
  const zone = utmZone(frame.epsg);
  const [easting, northing] = [frame.origin_easting + e, frame.origin_northing + n];
  const { lat, lon } = utmToLatLon(easting, northing, zone);
  return format === 'latlon' ? latLonText(lat, lon) : mgrs(easting, northing, zone, lat);
}

/**
 * Latitude and longitude to four places (about 10 m, inside a track's 2σ), each hemisphere letter against its figure:
 * `36.4195°N 114.5162°W`, 20 characters at most on any hemisphere, for a row with no room for `latLonText` (a lost row's
 * facts, C7; Task 8 review m-3).
 */
export function latLonShort(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(4)}°${lon >= 0 ? 'E' : 'W'}`;
}

/** A ground point (ENU m) as a row with little room writes it: MGRS as `gridText` does (10 m already), latitude and longitude by `latLonShort`. */
export function gridTextShort(e: number, n: number, frame: UtmFrame, format: CoordFormat): string {
  if (format !== 'latlon') return gridText(e, n, frame, format);
  const zone = utmZone(frame.epsg);
  const { lat, lon } = utmToLatLon(frame.origin_easting + e, frame.origin_northing + n, zone);
  return latLonShort(lat, lon);
}

/**
 * A ground point on a tile with no UTM frame the view reads (a synthetic test world, pre-flight H4; or a southern zone's):
 * whole metres east and north of its south-west corner, truncated as the grid's digits are, each with its unit so it
 * cannot be read as a grid reference cut short (Task 6 review M7), `E 1270 m N 645 m`.
 */
export function localText(e: number, n: number): string {
  return `E ${Math.floor(e)} m N ${Math.floor(n)} m`;
}

/**
 * The cursor readout's words (F12): the ground and its elevation above mean sea level, or a dash off the map. The
 * elevation names its datum, `612 m MSL`, as the drone card's does (`861 m MSL`, `cardText.ts`), so the readout and the
 * card read the same height the same way (M1.5a carry). With no UTM frame (`frame` null) the ground reads in the tile's
 * own metres (`localText`), whatever the format asks. Past the lettered grid (the ring of a tile near its range's edge) the
 * reference is a dash and the elevation still reads, `— · 612 m MSL`, unlike the bare dash off the map; latitude and
 * longitude still read there (Task 7 review M5).
 */
export function readoutText(e: number, n: number, heightM: number, frame: UtmFrame | null, format: CoordFormat): string {
  if (Number.isNaN(heightM)) return '—';
  return `${frame ? gridText(e, n, frame, format) : localText(e, n)} · ${Math.round(heightM)} m MSL`;
}
