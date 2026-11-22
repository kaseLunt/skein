import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { gridFigure } from './scene/grid';
import { ACTIVITY_CODE } from './transport/frame';
import type { TerrainHeader } from './transport/types';
import { newLabelState } from './ui/LabelLayer';
import { goRow } from './ui/ListPanel';
import { dronesName } from './ui/commsAlerts';
import { exerciseArea } from './ui/gridRef';
import { dtg } from './ui/dtg';
import { formatClock, formatSpan } from './ui/format';
import { type Face, faceChars, outsideFace } from './ui/glyphs';
import { CAP_HEIGHT, DESCENDER } from './ui/hfe';
import { timeStateText, timeStateWords } from './ui/hudMath';
import { droneLabel, ghostLabel, gridLabelText, lostLabel, trackLabel } from './ui/labels';
import { numberName, ownName } from './ui/trackNames';
import { gridText, localText, readoutText, utmFrameOf } from './ui/mgrs';

/*
 * Font coverage (design §4.2; build notes §6, I-5): every character the view shows as text is one its IBM Plex face draws,
 * so no text falls back to a system font. The committed WOFF2 files are read with Node's Brotli.
 */

const SRC = fileURLToPath(new URL('.', import.meta.url));
const FONTS = join(SRC, 'fonts');
const CSS = readFileSync(join(SRC, 'ui/app.css'), 'utf8');
/** Valley of Fire's header, whose UTM frame the cursor readout writes grid references in. */
const valley = JSON.parse(readFileSync(join(SRC, '../../scenarios/tiles/valley-of-fire/tile.json'), 'utf8')) as TerrainHeader;

/** WOFF2's known table tags, by the index a table directory entry's flags carry (WOFF2, table 1). */
const KNOWN_TAGS = ('cmap head hhea hmtx maxp name OS/2 post cvt_ fpgm glyf loca prep CFF_ VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx ' +
  'BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG_ sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort ' +
  'morx opbd prop trak Zapf Silf Glat Gloc Feat Sill').split(' ').map((t) => t.replace('_', ' '));

interface Table {
  data: DataView;
  transformed: boolean;
}

/** A WOFF2 file's tables, decompressed, each with whether WOFF2 stored it transformed. */
function woff2(file: string): Map<string, Table> {
  const bytes = readFileSync(join(FONTS, file));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== 0x774f4632 || view.getUint32(4) === 0x74746366) throw new Error(`${file}: not a single WOFF2 font`);
  let p = 48;
  const base128 = (): number => {
    let v = 0;
    for (let i = 0; i < 5; i++) {
      const b = bytes[p++];
      v = v * 128 + (b & 0x7f);
      if ((b & 0x80) === 0) return v;
    }
    throw new Error(`${file}: a UIntBase128 longer than 5 bytes`);
  };
  const entries: { tag: string; length: number; transformed: boolean }[] = [];
  for (let t = 0; t < view.getUint16(12); t++) {
    const flags = bytes[p++];
    let tag = KNOWN_TAGS[flags & 0x3f];
    if ((flags & 0x3f) === 63) {
      tag = bytes.toString('latin1', p, p + 4);
      p += 4;
    }
    const original = base128();
    // glyf and loca are transformed at version 0; every other table only at a non-zero version.
    const transformed = tag === 'glyf' || tag === 'loca' ? flags >> 6 === 0 : flags >> 6 !== 0;
    entries.push({ tag, length: transformed ? base128() : original, transformed });
  }
  // The tables follow one another in directory order, unpadded, in one Brotli stream.
  const data = brotliDecompressSync(bytes.subarray(p, p + view.getUint32(20)));
  const tables = new Map<string, Table>();
  let at = 0;
  for (const e of entries) {
    tables.set(e.tag, { data: new DataView(data.buffer, data.byteOffset + at, e.length), transformed: e.transformed });
    at += e.length;
  }
  return tables;
}

function table(tables: Map<string, Table>, tag: string): DataView {
  const t = tables.get(tag);
  if (!t) throw new Error(`no ${tag} table`);
  return t.data;
}

/** The glyph a code point maps to in a `cmap`, format 12 or 4 in a Unicode encoding; 0 for none. */
function glyphOf(cmap: DataView): (cp: number) => number {
  let f12 = -1;
  let f4 = -1;
  for (let i = 0; i < cmap.getUint16(2); i++) {
    const [platform, encoding, offset] = [cmap.getUint16(4 + i * 8), cmap.getUint16(6 + i * 8), cmap.getUint32(8 + i * 8)];
    if (!(platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10)))) continue;
    if (cmap.getUint16(offset) === 12) f12 = offset;
    if (cmap.getUint16(offset) === 4) f4 = offset;
  }
  if (f12 >= 0) {
    return (cp) => {
      for (let g = 0; g < cmap.getUint32(f12 + 12); g++) {
        const o = f12 + 16 + g * 12;
        if (cp >= cmap.getUint32(o) && cp <= cmap.getUint32(o + 4)) return cmap.getUint32(o + 8) + (cp - cmap.getUint32(o));
      }
      return 0;
    };
  }
  if (f4 < 0) throw new Error('no Unicode cmap');
  const segs = cmap.getUint16(f4 + 6) / 2;
  const [ends, starts] = [f4 + 14, f4 + 16 + segs * 2];
  const [deltas, offsets] = [starts + segs * 2, starts + segs * 4];
  return (cp) => {
    for (let s = 0; s < segs; s++) {
      if (cp > cmap.getUint16(ends + s * 2)) continue;
      const start = cmap.getUint16(starts + s * 2);
      if (cp < start) return 0;
      const [delta, range] = [cmap.getInt16(deltas + s * 2), cmap.getUint16(offsets + s * 2)];
      if (range === 0) return (cp + delta) & 0xffff;
      const g = cmap.getUint16(offsets + s * 2 + range + (cp - start) * 2);
      return g === 0 ? 0 : (g + delta) & 0xffff;
    }
    return 0;
  };
}

/** Whether `GSUB` lists `tnum`, or the digits 0–9 share one advance width: figures tabular either way. */
function tabular(tables: Map<string, Table>): boolean {
  const gsub = tables.get('GSUB')?.data;
  if (gsub) {
    const list = gsub.getUint16(6);
    for (let i = 0; i < gsub.getUint16(list); i++) {
      const o = list + 2 + i * 6;
      if (String.fromCharCode(...[0, 1, 2, 3].map((k) => gsub.getUint8(o + k))) === 'tnum') return true;
    }
  }
  const glyph = glyphOf(table(tables, 'cmap'));
  const metrics = table(tables, 'hhea').getUint16(34);
  const hmtx = tables.get('hmtx')!;
  // A transformed hmtx is a flags byte, then the advances alone; otherwise (advance, lsb) pairs.
  const advance = (g: number) => (hmtx.transformed ? hmtx.data.getUint16(1 + Math.min(g, metrics - 1) * 2) : hmtx.data.getUint16(Math.min(g, metrics - 1) * 4));
  return new Set([...'0123456789'].map((c) => advance(glyph(c.codePointAt(0)!)))).size === 1;
}

interface Declared {
  family: string;
  weight: number;
  /** The WOFF2 file under fonts/, or null for a local fallback. */
  file: string | null;
  range: [number, number][];
  block: string;
}

/** Every `@font-face` in app.css. */
function declared(): Declared[] {
  return [...CSS.matchAll(/@font-face\s*{([^}]*)}/g)].map(([, block]) => ({
    family: /font-family:\s*'([^']+)'/.exec(block)![1],
    weight: Number(/font-weight:\s*(\d+)/.exec(block)![1]),
    file: /url\('\.\.\/fonts\/([^']+)'\)/.exec(block)?.[1] ?? null,
    range: (/unicode-range:\s*([^;]+);/.exec(block)?.[1] ?? 'U+0-10FFFF').split(',').map((part): [number, number] => {
      const [a, b] = part.trim().replace(/^U\+/i, '').split('-');
      return [parseInt(a, 16), parseInt(b ?? a, 16)];
    }),
    block,
  }));
}

const ROLE: Record<string, Face> = { 'IBM Plex Sans': 'sans', 'IBM Plex Mono': 'mono' };
const hex = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
const claims = (f: Declared, cp: number) => f.range.some(([a, b]) => cp >= a && cp <= b);

describe('the Plex faces draw every character their role shows (design §4.2)', () => {
  const faces = declared().filter((f) => f.file !== null);

  test('the faces are Sans 400 and 600 and Mono 400 and 600, from committed files, every file declared', () => {
    expect([...new Set(faces.map((f) => `${f.family} ${f.weight}`))].sort()).toEqual(['IBM Plex Mono 400', 'IBM Plex Mono 600', 'IBM Plex Sans 400', 'IBM Plex Sans 600']);
    const files = [...new Set(faces.map((f) => f.file!))].sort();
    expect(readdirSync(FONTS).filter((n) => n.endsWith('.woff2')).sort()).toEqual(files);
    for (const f of files) expect(statSync(join(FONTS, f)).size, f).toBeGreaterThan(0);
  });

  test("each face draws its role's characters, each from a file whose unicode-range claims it", () => {
    const missing: string[] = [];
    for (const key of new Set(faces.map((f) => `${f.family}|${f.weight}`))) {
      const [family, weight] = key.split('|');
      const files = faces.filter((f) => f.family === family && String(f.weight) === weight).map((f) => ({ f, glyph: glyphOf(table(woff2(f.file!), 'cmap')) }));
      for (const cp of faceChars(ROLE[family])) {
        if (!files.some(({ f, glyph }) => claims(f, cp) && glyph(cp) !== 0)) missing.push(`${family} ${weight}: ${hex(cp)} ${String.fromCodePoint(cp)}`);
      }
    }
    expect(missing).toEqual([]);
    // The reader tells a glyph from none, so the check above cannot pass vacuously: the pointer ▸ is in no
    // file, and σ is in the Greek split alone.
    const [latin1, greek] = ['IBMPlexSans-Regular-Latin1.woff2', 'IBMPlexSans-Regular-Greek.woff2'].map((f) => glyphOf(table(woff2(f), 'cmap')));
    expect([latin1(0x25b8), latin1(0x3c3)]).toEqual([0, 0]);
    expect(greek(0x3c3)).toBeGreaterThan(0);
  });

  test("Plex Sans keeps tabular figures after IBM's split", () => {
    const withDigits = faces.filter((f) => f.family === 'IBM Plex Sans' && claims(f, 0x30));
    expect(withDigits.length).toBe(2);
    for (const f of withDigits) expect(tabular(woff2(f.file!)), f.file!).toBe(true);
  });

  test("Plex Sans's and Plex Mono's OS/2 cap height and typo descender are hfe.ts's: 698 and −220 per 1000 em", () => {
    // The Sans 400 face that draws the Latin words, and each Mono face that draws the map's labels (M1.5d Task 5 review
    // m-1: the labels' capitals are Mono's); OS/2 version 2 and later puts `sTypoDescender` at byte 70 and `sCapHeight` at
    // 88. Per 1000 em: the head table's units per em.
    const latin = faces.filter((f) => ((f.family === 'IBM Plex Sans' && f.weight === 400) || f.family === 'IBM Plex Mono') && claims(f, 0x41));
    expect(latin.map((f) => `${f.family} ${f.weight}`).sort()).toEqual(['IBM Plex Mono 400', 'IBM Plex Mono 600', 'IBM Plex Sans 400']);
    for (const f of latin) {
      const file = woff2(f.file!);
      const os2 = table(file, 'OS/2');
      expect([table(file, 'head').getUint16(18), os2.getUint16(0) >= 2], f.file!).toEqual([1000, true]);
      expect([os2.getInt16(88), os2.getInt16(70)], f.file!).toEqual([CAP_HEIGHT, -DESCENDER]);
    }
    expect([CAP_HEIGHT, -DESCENDER]).toEqual([698, -220]);
  });
});

describe('the words the view shows draw in Plex Sans (design §4.2)', () => {
  const sources = (dir = ''): string[] =>
    readdirSync(join(SRC, dir)).flatMap((name) => {
      const path = dir ? `${dir}/${name}` : name;
      if (statSync(join(SRC, path)).isDirectory()) return name === 'wasm' || name === 'fixtures' ? [] : sources(path);
      return /\.(ts|tsx|css)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
    });

  /** A source's text without its comments. */
  const code = (path: string) => readFileSync(join(SRC, path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');

  test('every non-ASCII character in the source is one Plex Sans draws: every other mark is an icon', () => {
    const found: string[] = [];
    for (const path of sources()) {
      const odd = outsideFace([...code(path)].filter((c) => c.codePointAt(0)! > 0x7e).join(''), 'sans');
      if (odd.length > 0) found.push(`${path}: ${odd.map((c) => `${hex(c.codePointAt(0)!)} ${c}`).join(', ')}`);
    }
    expect(found).toEqual([]);
  });

  test('the text set in Plex Mono draws in Plex Mono: the clocks and the identifiers', () => {
    // The Mono list is a subset of the Sans list, so the scan above passes a → or a σ in text set in Mono, which
    // Plex Mono's file does not draw. So every text set in Mono is made here, by the code that makes it:
    const shown = [
      // The HUD's clock, a moment in mission time (`T+`), and the timeline's, "elapsed / duration".
      formatClock(3100, 10),
      `${formatClock(3100, 10)} / ${formatSpan(12_000, 10)}`,
      formatClock(599_990, 10),
      // The time chip's head in replay, a clock too (`REPLAY · head T+07:40`), set in Mono beside the HUD's.
      timeStateWords({ kind: 'replay', head: 4600 }, 10).head!,
      // The strip's Zulu date-time group beside the clock (ruling 5), in full and as the compact strip shows it.
      dtg(Date.UTC(2026, 8, 30, 13, 59, 50), 3100, 10),
      dtg(Date.UTC(2026, 8, 30, 13, 59, 50), 3100, 10, true),
      // Drone, track and ghost labels and the station's; the drone and track panels' titles say the same.
      droneLabel(12, ACTIVITY_CODE.Custody, 180, 'near')!.line1,
      trackLabel(39, 12, 3, 0, true, false).line1,
      ghostLabel(11).line1,
      newLabelState(() => 0).station.line1,
      // A lost track's label (ruling 4; M1.5c Task 8): its station number.
      lostLabel(41, 2800, 10).line1,
      // The comms rows' names in the alert queue (M2a Task 12), each set in Mono as every alert row's name is: a run of
      // drones as a range, its hyphen ASCII (Plex Mono draws no en dash), and a pair.
      dronesName(Array.from({ length: 15 }, (_, i) => 36 + i)),
      dronesName([7, 9]),
      // The MGRS grid's figures (M1.5d Task 4; D3): a kilometer's two digits and a hundred meters' three, digits alone.
      gridLabelText(gridFigure(722_000, 1000)).line1,
      gridLabelText(gridFigure(722_300, 100)).line1,
      // A station number of four digits, and a node's own identity, a drone's and the ground station's (F38).
      numberName(1204),
      ownName({ origin: 12, seq: 26 }),
      ownName({ origin: 0, seq: 5 }),
      // The drone card's Position fact, a coordinate (F8): MGRS, latitude and longitude, or a tile's own meters.
      gridText(5115, 5115, utmFrameOf(valley)!, 'mgrs'),
      gridText(5115, 5115, utmFrameOf(valley)!, 'latlon'),
      localText(10230, 10230),
      // A grid reference typed into a list's search (M1.5d Task 6; E8): its Go to row's reference, read back to the meter,
      // and a refused one's words as typed.
      goRow('22310 34500', utmFrameOf(valley), exerciseArea(valley))!.label.replace(/^Go to /, ''),
      goRow('qa 2231 345', utmFrameOf(valley), exerciseArea(valley))!.label,
    ];
    expect(shown.flatMap((t) => outsideFace(t, 'mono'))).toEqual([]);
    // Every month the DTG can name draws in Mono too.
    const months = Array.from({ length: 12 }, (_, m) => dtg(Date.UTC(2026, m, 1), 0, 10));
    expect(months.flatMap((t) => outsideFace(t, 'mono'))).toEqual([]);
    expect(new Set(months.map((t) => t.slice(-6, -3))).size).toBe(12);
    // The texts are the ones the view shows.
    expect(shown).toEqual(['T+05:10', 'T+05:10 / 20:00', 'T+999:59', 'T+07:40', '301405Z SEP 26', '301405Z', 'D12', 'T039', 'V12', 'GS', 'T041', 'D36-D50', 'D7, D9', '22', '223', 'T1204', 'D12·#26', 'GS·#5', '11S QA 2231 3450', '36.42999° N 114.52008° W', 'E 10230 m N 10230 m', '11S QA 22310 34500', 'qa 2231 345']);
    // The time chip's words are set in Sans, its head's time in Mono (above); every character it shows draws in either
    // face, so the Mono list covers all the chip and the clock beside it use.
    const chip = [{ kind: 'head' } as const, { kind: 'replay', head: 599_990 } as const, { kind: 'complete' } as const].map((s) => timeStateText(s, 10));
    expect(chip).toEqual(['AT HEAD', 'REPLAY · head T+999:59', 'RUN COMPLETE']);
    expect(chip.flatMap((t) => [...outsideFace(t, 'sans'), ...outsideFace(t, 'mono')])).toEqual([]);
    // Nothing else is set in Mono: a new use of the `mono` class or of `LabelText.mono` adds its text above. Counted per
    // file, so a new use in a file that already sets Mono is seen too.
    const setsMono = /className=["'`][^"'`]*\bmono\b|'l1 mono'|\bmono: true\b|\.mono\s*\{/g;
    const uses = Object.fromEntries(
      sources()
        .map((p): [string, number] => [p, code(p).match(setsMono)?.length ?? 0])
        .filter(([, n]) => n > 0)
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    );
    expect(uses).toEqual({
      // An alert entry's name (`T039`, under View as `D12·#26`) and its time (`T+05:10`), in the texts above (M1.5c Task 7),
      // and a lost entry's last measured position, a coordinate (above; M1.5c Task 8).
      'ui/AlertsPanel.tsx': 3,
      // The card's title (`D12`, the track card's `T039` or `D12·#3`) and a coordinate fact (a Position).
      'ui/Card.tsx': 2,
      // The readout's two forms, the grid reference and the local one (below).
      'ui/CursorReadout.tsx': 2,
      // A placed source's coordinates, `E … · N … m`, in the exercise panel's list (M2b).
      'ui/ExercisePanel.tsx': 1,
      // The time chip's head, the clock and the Zulu date-time group beside it, and the bell's count (digits; M1.5c Task 7).
      'ui/Hud.tsx': 4,
      // A label's first line, and the probe that measures it; the station's label moved to `labels.ts` (`stationLabel`, M2a
      // Task 8).
      'ui/LabelLayer.tsx': 2,
      // The search's Go to row: a grid reference read back, and a refused one as typed (M1.5d Task 6), in the texts above.
      'ui/ListPanel.tsx': 2,
      // The clock.
      'ui/Timeline.tsx': 1,
      // The Alerts button's badge count (digits; M1.5c Task 7), and the Orders button's count in progress (digits; M1.5c Task 9).
      'ui/ToolRail.tsx': 2,
      'ui/app.css': 1,
      // Every card's Position fact (`positionFact`, `mono: true`): the drone card's, the track card's in every lens, and the
      // station card's of a silent drone (M2a Task 9), a coordinate (above), which the card's facts set in Mono.
      'ui/cardText.ts': 1,
      // The drone, track and ghost labels' first lines (a silent drone's `D12` among them, M2a Task 6; a track's in each of its
      // five states: unheld, stale, short, high, plain), a lost track's (M1.5c Task 8), the MGRS grid's figures (M1.5d Task 4),
      // the ground station's `GS` (`stationLabel`, from `LabelLayer.tsx`; M2a Task 8), and a drone ghost's `D37`
      // (`droneGhostLabel`, the drone's form, in the texts above; M2a Task 10), plus the same drone
      // identifier on the degraded label's branch (M2b), on the relay's, and on the selected drone's ghost (heal console).
      'ui/labels.ts': 16,
      // A track's name and a ghost's in the Tracks list (`numberName` or `ownName`, and `V2`), a lost track's in Needs
      // attention (`numberName`, M1.5c Task 6), and a drone's in the Drones list (`D12`, as its label), and a drone the
      // station never heard, its `NO REPORT` row in Out of contact (`D44`, the same form; M2a Task 9), in the texts above.
      'ui/lists.ts': 5,
    });
  });

  test('the cursor readout draws in Plex Mono: the grid reference, latitude and longitude, the local metres and the dash (F12)', () => {
    const frame = utmFrameOf(valley)!;
    const texts = [
      readoutText(5115, 5115, 612.4, frame, 'mgrs'),
      readoutText(5115, 5115, 612.4, frame, 'latlon'),
      // The far corners of the context ring, south-west and north-east, and a four-figure elevation.
      readoutText(-10225, -10225, 1234.4, frame, 'latlon'),
      readoutText(20455, 20455, 1234.4, frame, 'mgrs'),
      readoutText(10230, 10230, 1234.4, null, 'mgrs'),
      readoutText(0, 0, Number.NaN, frame, 'mgrs'),
    ];
    expect(texts.flatMap((t) => outsideFace(t, 'mono').map((c) => `${t}: ${c}`))).toEqual([]);
    // Every mark the readout sets beside letters, digits, spaces and points: the separator, the degree sign and the dash.
    expect([...new Set([...texts.join('')].filter((c) => !/[0-9A-Za-z .]/.test(c)))].sort()).toEqual(['·', '°', '—'].sort());
  });

  test('the scenario, area and tile names the chrome shows draw in Plex Sans', () => {
    const root = join(SRC, '../../scenarios');
    const names: string[] = [];
    for (const f of readdirSync(root).filter((n) => n.endsWith('.json'))) {
      const s = JSON.parse(readFileSync(join(root, f), 'utf8')) as { name: string; areas?: { name: string }[] };
      names.push(s.name, ...(s.areas ?? []).map((a) => a.name));
    }
    for (const d of readdirSync(join(root, 'tiles'))) names.push((JSON.parse(readFileSync(join(root, 'tiles', d, 'tile.json'), 'utf8')) as { name: string }).name);
    expect(names.flatMap((n) => outsideFace(n, 'sans').map((c) => `${n}: ${c}`))).toEqual([]);
  });
});

test("each metric-matched fallback's ascent, descent and line gap are Plex's own at its size-adjust (design §4.2)", () => {
  const fallbacks = declared().filter((f) => f.file === null);
  // Sans and Mono, 400 and 600: an empty list would pass the checks below vacuously.
  expect(fallbacks.map((f) => `${f.family} ${f.weight}`).sort()).toEqual(['Plex Mono Fallback 400', 'Plex Mono Fallback 600', 'Plex Sans Fallback 400', 'Plex Sans Fallback 600']);
  const off: string[] = [];
  for (const fb of fallbacks) {
    const family = fb.family === 'Plex Sans Fallback' ? 'IBM Plex Sans' : 'IBM Plex Mono';
    const t = woff2(declared().find((f) => f.family === family && f.weight === fb.weight && claims(f, 0x41))!.file!);
    const [upm, hhea] = [table(t, 'head').getUint16(18), table(t, 'hhea')];
    const adjust = Number(/size-adjust:\s*([\d.]+)%/.exec(fb.block)![1]) / 100;
    const want = { ascent: hhea.getInt16(4), descent: -hhea.getInt16(6), 'line-gap': hhea.getInt16(8) };
    for (const [k, units] of Object.entries(want)) {
      const v = (100 * units) / upm / adjust;
      const got = Number(new RegExp(`${k}-override:\\s*([\\d.]+)%`).exec(fb.block)?.[1]);
      if (!(Math.abs(got - v) <= 0.05)) off.push(`${fb.family} ${fb.weight}: ${k}-override: ${v.toFixed(2)}%, not ${got}%`);
    }
  }
  expect(off).toEqual([]);
});
