import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ACTIVITY_CODE } from '../transport/frame';
import { altitudeAmplifier, droneLabel, trackLabel } from '../ui/labels';
import { type Condition, SLOT_MAPS, type SlotMap, slotBox } from './slotMaps';
import { BOX_PX, SYMBOLS, type Point, type Shape, cellOf, droneCell, trackCell } from './symbolGeometry';

const C = BOX_PX / 2;
/** `web/src/`, as a URL path: module names in the import walk are read relative to it (Task 12 review m-4). */
const SRC_ROOT = new URL('../', import.meta.url).pathname;
/** A shape, a list of them or an outline's points, as text: two compare equal only when every field and point does. */
const key = (s: Shape | Shape[] | Shape['points']) => JSON.stringify(s);
const inside = (box: number[], [x, y]: [number, number]) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];

/**
 * Whether every point of `s` lies inside `outline` (an open one closed along its ends, as its fill closes it), at least both
 * half-strokes from each segment the outline strokes: the mark's ink inside the frame's, touching none of it.
 */
function clearInside(outline: Shape, s: Shape): boolean {
  const pts = outline.points;
  const n = pts.length;
  const strokes = Array.from({ length: outline.closed ? n : n - 1 }, (_, i): [Point, Point] => [pts[i], pts[(i + 1) % n]]);
  const toStroke = ([px, py]: Point, [a, b]: [Point, Point]) => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
  };
  // Even-odd: a ray to the right crosses the closed outline an odd number of times from inside.
  const within = ([px, py]: Point) =>
    pts.reduce((odd, a, i) => {
      const b = pts[(i + 1) % n];
      return a[1] > py !== b[1] > py && px < a[0] + ((py - a[1]) * (b[0] - a[0])) / (b[1] - a[1]) ? !odd : odd;
    }, false);
  return s.points.every((p) => within(p) && strokes.every((g) => toStroke(p, g) >= outline.width / 2 + s.width / 2));
}

/** What an atlas condition draws: the shapes and marks its cell adds to its base and drops from it; a baseline, its whole cell. */
function drawnChange(cell: number, base: number | null): string {
  const xs = [...SYMBOLS[cell].shapes, ...SYMBOLS[cell].attention];
  if (base === null) return key(xs);
  const bs = [...SYMBOLS[base].shapes, ...SYMBOLS[base].attention];
  return JSON.stringify({ added: xs.filter((s) => !bs.some((t) => key(t) === key(s))), dropped: bs.filter((s) => !xs.some((t) => key(t) === key(s))) });
}

/**
 * The conditions of one map that repeat a value another owns: the same words in the same slot, and for the atlas, by what
 * is drawn whatever the words (Task 4 review m-4): the same change in the same slot, or the same cell read against the same
 * base.
 */
function twoOwners(m: SlotMap): string[] {
  const atlas = m.conditions.filter((c) => c.drawnBy === 'atlas' && c.cell !== null);
  const repeats = (rows: Condition[], of: (c: Condition) => string, what: string) =>
    rows.filter((c, i) => rows.findIndex((d) => of(d) === of(c)) !== i).map((c) => `${m.symbol}: ${c.name} repeats a ${what}`);
  return [
    ...repeats(m.conditions, (c) => `${c.slot}=${c.value}`, 'slot value'),
    ...repeats(atlas, (c) => `${c.slot}=${drawnChange(c.cell!, c.base)}`, 'drawn change'),
    ...repeats(atlas, (c) => `${c.cell}/${c.base}`, 'cell and base'),
  ];
}

describe('the slot maps (design §4.5, TR1 for every symbol)', () => {
  test('no slot value has two owners on one symbol, by its words or by what it draws; a condition may own several', () => {
    for (const m of SLOT_MAPS) expect(twoOwners(m), m.symbol).toEqual([]);
    // The check sees what it must: a value's words reused, and idle drawn with custody's cell under its own words.
    const drone = SLOT_MAPS.find((m) => m.symbol === 'drone')!;
    const edit = (name: string, change: Partial<Condition>): SlotMap => ({ ...drone, conditions: drone.conditions.map((c) => (c.name === name ? { ...c, ...change } : c)) });
    expect(twoOwners(edit('degraded', { value: 'broken ring' }))).toEqual(['drone: degraded repeats a slot value']);
    expect(twoOwners(edit('idle', { cell: droneCell('custody') }))).toEqual(['drone: idle repeats a drawn change', 'drone: idle repeats a cell and base']);
    // Other cells, the same change: the held fill read on the unmarked cells draws what `held (custody)` draws.
    const track = SLOT_MAPS.find((m) => m.symbol === 'track')!;
    const heldAgain: Condition = { name: 'held again', slot: 'fill', value: 'filled, unmarked', since: 'M1', drawnBy: 'atlas', cell: trackCell({ held: true, high: false, mark: false }), base: trackCell({ held: false, high: false, mark: false }) };
    expect(twoOwners({ ...track, conditions: [...track.conditions, heldAgain] })).toEqual(['track: held again repeats a drawn change']);
  });

  test('live conditions are drawn now; reserved ones, a later slice’s, have no cell until they land (S5)', () => {
    for (const m of SLOT_MAPS) {
      for (const c of m.conditions) {
        // M2a's rows are live, every one: the drone's three (Task 6) and the station's `mast up` (Task 8), each atlas row
        // with its cell.
        // M2c's two are the heal console's: the climbed chevron, in the atlas, and the relay's word on the label.
        const live = c.since === 'M1' || c.since === 'M1.5' || c.since === 'M2a' || c.since === 'M2b' || c.since === 'M2c';
        expect(live || c.cell === null, `${m.symbol}: ${c.name}`).toBe(true);
        if (live && c.drawnBy === 'atlas') expect(c.cell, `${m.symbol}: ${c.name}`).not.toBeNull();
      }
    }
    const drone = SLOT_MAPS.find((m) => m.symbol === 'drone')!.conditions;
    expect(drone.filter((c) => c.since === 'M2b').map((c) => c.name)).toEqual(['degraded', 'deaf', 'jammed']);
    expect(drone.find((c) => c.name === 'degraded')).toMatchObject({ cell: droneCell('search', false, 'plain'), base: droneCell('search') });
    expect(drone.find((c) => c.name === 'no contact')).toMatchObject({ slot: 'ne', value: 'broken ring', since: 'M2a', cell: droneCell('search', true), base: droneCell('search') });
    expect(drone.filter((c) => c.since === 'M2a').map((c) => c.name).sort()).toEqual(['last heard', 'no contact', 'silent']);
    // The heal console's: the chevron above the frame, read against the plain searcher, and `RELAY` on the label.
    expect(drone.find((c) => c.name === 'climbed')).toMatchObject({ slot: 'top', value: 'open up-chevron', since: 'M2c', drawnBy: 'atlas', cell: droneCell('search', false, false, true), base: droneCell('search') });
    expect(drone.filter((c) => c.since === 'M2c').map((c) => [c.name, c.slot, c.drawnBy])).toEqual([['climbed', 'top', 'atlas'], ['relay (climbed, heard directly)', 'line2', 'label']]);
    // The station's own: its mast in the NE slot, read against the plain station (U12; S5).
    expect(SLOT_MAPS.find((m) => m.symbol === 'station')!.conditions.find((c) => c.name === 'mast up')).toMatchObject({ slot: 'ne', since: 'M2a', cell: cellOf('ground-station-mast'), base: cellOf('ground-station') });
  });

  test('each live condition changes its symbol inside its own slot and nowhere else', () => {
    for (const m of SLOT_MAPS) {
      for (const c of m.conditions) {
        if (c.drawnBy !== 'atlas' || c.cell === null || c.base === null) continue;
        const [x, b] = [SYMBOLS[c.cell], SYMBOLS[c.base]];
        const box = slotBox(c.slot, c.cell, c.base);
        const added = x.shapes.filter((s) => !b.shapes.some((t) => key(t) === key(s)));
        const removed = b.shapes.filter((s) => !x.shapes.some((t) => key(t) === key(s)));
        const what = `${m.symbol}: ${c.name}`;
        if (c.slot === 'mark') {
          // The attention mark alone: the frame untouched, the mark above it.
          expect([added.length, removed.length, b.attention.length, x.attention.length], what).toEqual([0, 0, 0, 1]);
          expect(x.attention[0].points.every((p) => inside(box, p)), what).toBe(true);
          continue;
        }
        if (c.slot === 'fill' || c.slot === 'frame') {
          expect(key(x.attention) === key(b.attention), what).toBe(true);
          // The same outline, its fill or its weight changed; any other shape added lies inside it (idle's center dot).
          const outline = key(b.shapes[0].points);
          expect(key(x.shapes[0].points) === outline, what).toBe(true);
          expect(removed.every((s) => key(s.points) === outline), what).toBe(true);
          const marks = added.filter((s) => key(s.points) !== outline);
          expect(added.length > 0 && marks.every((s) => s.points.every((p) => inside(box, p))), what).toBe(true);
          // Inside the outline itself, its ink clear of the outline's: a mark that touches the frame changes the frame.
          expect(marks.every((s) => clearInside(b.shapes[0], s)), what).toBe(true);
        } else if (key(x.shapes) === key(b.shapes)) {
          // A badge in the mark channel (M2a's no contact, in the attention ink): the frame untouched, its strokes inside the slot.
          const marks = x.attention.filter((s) => !b.attention.some((t) => key(t) === key(s)));
          expect(marks.length > 0 && marks.every((s) => s.points.every((p) => inside(box, p))), what).toBe(true);
        } else {
          // A badge in the frame's ink, or the outer frame: shapes added, all inside the slot, none taken away, the mark untouched.
          expect(key(x.attention) === key(b.attention), what).toBe(true);
          expect([added.length > 0, removed.length], what).toEqual([true, 0]);
          expect(added.every((s) => s.points.every((p) => inside(box, p))), what).toBe(true);
          if (c.slot === 'outer') expect(added.every((s) => s.points.every(([px, py]) => Math.hypot(px - C, py - C) > 9)), what).toBe(true);
          // Its ink too, the stroke's half-width about each point: a badge in the frame's ink (the station's mast) stands wholly in its slot.
          if (c.slot !== 'outer') expect(added.every((s) => s.points.every(([px, py]) => inside(box, [px - s.width / 2, py - s.width / 2]) && inside(box, [px + s.width / 2, py + s.width / 2]))), what).toBe(true);
        }
      }
    }
  });

  test('no symbol is dashed: dashed is planned, which only previews and pending orders are (TR1)', () => {
    expect(SYMBOLS.flatMap((s) => s.shapes.filter((x) => x.dashed).map(() => s.name))).toEqual([]);
  });

  test("each map's SIDC is its symbols' own", () => {
    for (const m of SLOT_MAPS) {
      for (const c of m.conditions) {
        for (const cell of [c.cell, c.base]) if (cell !== null) expect(SYMBOLS[cell].sidc, `${m.symbol}: ${c.name}`).toBe(m.sidc);
      }
    }
  });

  test('the reserved rows are the later slices’ extension points, exactly: the names, slots, values and slices an interface (S5)', () => {
    // Each the slice that draws it, in M2's order. A slice that draws its row keeps its `since` and gives it a cell.
    const later = SLOT_MAPS.flatMap((m) => m.conditions.filter((c) => c.since !== 'M1' && c.since !== 'M1.5').map((c) => [m.symbol, c.name, c.slot, c.value, c.since, c.drawnBy]));
    expect(later).toEqual([
      ['drone', 'relay', 'nw', 'R', 'M2e', 'atlas'],
      ['drone', 'no contact', 'ne', 'broken ring', 'M2a', 'atlas'],
      ['drone', 'degraded', 'ne', 'wave with a bar', 'M2b', 'atlas'],
      ['drone', 'silent', 'tone', 'friendly at 0.78 luminance', 'M2a', 'tint'],
      ['drone', 'climbed', 'top', 'open up-chevron', 'M2c', 'atlas'],
      ['drone', 'relay (climbed, heard directly)', 'line2', 'RELAY', 'M2c', 'label'],
      ['drone', 'last heard', 'line2', 'LAST 0:42', 'M2a', 'label'],
      ['drone', 'deaf', 'line2', 'DEAF 0:14', 'M2b', 'label'],
      ['drone', 'jammed', 'line2', 'JAMMED', 'M2b', 'label'],
      ['station', 'mast up', 'ne', 'mast', 'M2a', 'atlas'],
    ]);
  });

  test('the atlas conditions drawn now, each with its cell and the base it is read against: a condition lost or pointed at the wrong cell fails here', () => {
    const name = (cell: number | null) => (cell === null ? null : SYMBOLS[cell].name);
    const drawn = SLOT_MAPS.flatMap((m) => m.conditions.filter((c) => c.drawnBy === 'atlas' && c.cell !== null).map((c) => [`${m.symbol}: ${c.name}`, c.slot, name(c.cell), name(c.base)]));
    expect(drawn).toEqual([
      ['drone: searching', 'fill', 'drone-search', null],
      ['drone: holding custody', 'fill', 'drone-custody', 'drone-search'],
      ['drone: idle', 'fill', 'drone-idle', 'drone-search'],
      ['drone: handing over', 'nw', 'drone-handover', 'drone-custody'],
      ['drone: no contact', 'ne', 'drone-search-silent', 'drone-search'],
      ['drone: degraded', 'ne', 'drone-search-degraded-plain', 'drone-search'],
      ['drone: climbed', 'top', 'drone-search-climbed', 'drone-search'],
      ['track: unheld', 'fill', 'track-unheld-mark', null],
      ['track: held (custody)', 'fill', 'track-held-mark', 'track-unheld-mark'],
      ['track: needs attention', 'mark', 'track-held-mark', 'track-held'],
      ['track: high priority', 'outer', 'track-held-high', 'track-held'],
      ['ghost: true vehicle, tracked', 'frame', 'ghost', null],
      ['ghost: true vehicle, not in the picture', 'frame', 'ghost-untracked', 'ghost'],
      ['station: ground station', 'frame', 'ground-station', null],
      ['station: mast up', 'ne', 'ground-station-mast', 'ground-station'],
      ['lost: lost track', 'frame', 'lost', null],
    ]);
    // Eleven against a base, the climbed chevron the newest: the readability suite's sprite check reads each.
    expect(drawn.filter((d) => d[3] !== null)).toHaveLength(11);
  });

  test("each slot's box: the badges' at their anchors, the mark above the frame, the fill on the outline's ink alone; no two of a symbol's slots overlap", () => {
    const close = (got: number[], want: number[], what: string) => got.forEach((v, i) => expect(v, `${what} [${i}]`).toBeCloseTo(want[i], 5));
    const [search, custody, handover] = [droneCell('search'), droneCell('custody'), droneCell('handover')];
    const [unheldMark, held, heldMark] = [trackCell({ held: false, high: false, mark: true }), trackCell({ held: true, high: false, mark: false }), trackCell({ held: true, high: false, mark: true })];
    // The badges: 5 px about (C − 15, C − 13) and (C + 15, C − 13), and the badge stroke's 1.5 px.
    close(slotBox('nw', handover, custody), [2.5, 4.5, 15.5, 17.5], 'nw');
    close(slotBox('ne', search, search), [32.5, 4.5, 45.5, 17.5], 'ne');
    // The mark: 5 px each side of the center, from the cell's top down to the held frame's ink (r 9 and half its stroke).
    close(slotBox('mark', heldMark, held), [19, 0, 29, 14], 'mark');
    // The fill and the frame: the outline's points and half its stroke in either cell, never the attention mark above it.
    close(slotBox('fill', custody, search), [16, 14.5, 32, 33.5], 'drone fill');
    close(slotBox('fill', heldMark, unheldMark), [14, 14, 34, 34], 'track fill');
    close(slotBox('frame', cellOf('ghost-untracked'), cellOf('ghost')), [13.75, 13.75, 34.25, 34.25], 'ghost frame');
    close(slotBox('outer', held, held), [0, 0, BOX_PX, BOX_PX], 'outer');
    // The badges, the mark and the fill each keep their own ground (edges may touch); the outer frame rings them all.
    const overlap = (a: number[], b: number[]) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    // The top slot (the climbed chevron): 5 px each side of the center, from the cell's top down to the arch's ink.
    close(slotBox('top', droneCell('search', false, false, true), search), [19, 0, 29, 14.5], 'top');
    const drone: [string, number[]][] = [
      ['drone fill', slotBox('fill', custody, search)],
      ['drone nw', slotBox('nw', handover, custody)],
      ['drone ne', slotBox('ne', search, search)],
      ['drone top', slotBox('top', droneCell('search', false, false, true), search)],
    ];
    const track: [string, number[]][] = [
      ['track fill', slotBox('fill', heldMark, unheldMark)],
      ['track mark', slotBox('mark', heldMark, held)],
    ];
    for (const group of [drone, track]) {
      for (const [i, [a, ba]] of group.entries()) for (const [b, bb] of group.slice(i + 1)) expect(overlap(ba, bb), `${a} and ${b}`).toBe(false);
    }
  });

  test('the sprite check stays out of the main chunk without moving three.js: no module it reaches imports the atlas by value (Bundle; Task 4 review m-1)', () => {
    // A value import of `symbolAtlas.ts` (and so of three) anywhere the lazily loaded check reaches makes the bundler move
    // three and the symbol modules out of `index-*.js` into a shared chunk the page loads at start: 3.5 kB more gzip, and a
    // chunk the bundle loop, which reads `index-*`, does not count. The page hands the atlas builder in (`main.tsx`). So
    // every module reached from `slotSprites.ts` is read, an import or a re-export, in either quote; three itself is barred
    // from the two modules only the lazy chunk holds. The build fails on a split from any other cause (`bundleCheck.ts`).
    const specifier = /^\s*(?:import|export)\s+(type\s+)?(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/gm;
    // It reads every form: a double-quoted import, a re-export, a bare import, one over several lines; a type-only import or
    // re-export as a type; and no string that merely names the module.
    const read = (text: string) => [...text.matchAll(specifier)].map((m) => [m[2], m[1] !== undefined]);
    const forms = [`import { A } from "./symbolAtlas";`, `export { A } from './symbolAtlas';`, `import './symbolAtlas';`, `import {\n  A,\n  B,\n} from './symbolAtlas';`];
    expect(forms.map(read)).toEqual(forms.map(() => [['./symbolAtlas', false]]));
    expect([read(`import type { A } from './symbolAtlas';`), read(`export type { A } from "./symbolAtlas";`)]).toEqual([[['./symbolAtlas', true]], [['./symbolAtlas', true]]]);
    expect(read(`export const A = 'x';\nconst atlas = './symbolAtlas';`)).toEqual([]);
    const reached = new Set<string>();
    const barred: string[] = [];
    const walk = (url: URL) => {
      // The module's path under `src/`, cut at this file's own root, not at the first `/src/` in the checkout's path.
      const name = url.pathname.slice(SRC_ROOT.length);
      if (reached.has(name)) return;
      reached.add(name);
      for (const [, typeOnly, from] of readFileSync(url, 'utf8').matchAll(specifier)) {
        if (typeOnly !== undefined) continue;
        if (from === 'three' && /^scene\/slot(Sprites|Maps)\.ts$/.test(name)) barred.push(`${name} imports three`);
        if (!from.startsWith('.')) continue;
        const next = ['.ts', '.tsx'].map((ext) => new URL(`${from}${ext}`, url)).find((u) => existsSync(u));
        if (next === undefined) throw new Error(`${name}: ${from} not found`);
        if (next.pathname.endsWith('/scene/symbolAtlas.ts')) barred.push(`${name} imports ${from}`);
        else walk(next);
      }
    };
    walk(new URL('./slotSprites.ts', import.meta.url));
    expect(barred).toEqual([]);
    expect(['scene/slotSprites.ts', 'scene/slotMaps.ts', 'scene/symbolGeometry.ts', 'scene/lineWidths.ts'].filter((f) => !reached.has(f))).toEqual([]);
  });

  test("the label rows' values are the labels' own words, where the label is drawn today (C14)", () => {
    const value = (symbol: SlotMap['symbol'], name: string) => SLOT_MAPS.find((m) => m.symbol === symbol)!.conditions.find((c) => c.name === name && c.slot === 'line2')!.value;
    expect(value('drone', 'handing over')).toBe(droneLabel(12, ACTIVITY_CODE.Handover, 180, 'mid')!.line2);
    expect(value('drone', 'altitude')).toBe(altitudeAmplifier(180));
    // The relay at the middle tier, where a searcher has no label: its word alone (heal console design, item 2).
    expect(value('drone', 'relay (climbed, heard directly)')).toBe(droneLabel(12, ACTIVITY_CODE.Search, 300, 'mid', null, false, null, 0, false, true)!.line2);
    // A silent drone at the middle tier, heard 42 s ago (M2a: drawn now).
    expect(value('drone', 'last heard')).toBe(droneLabel(12, ACTIVITY_CODE.Search, 180, 'mid', 42.9)!.line2);
    expect(value('track', 'unheld')).toBe(trackLabel(39, 12, 3, 0, false, false).line2);
    expect(value('track', 'stale (not measured for 10 s)')).toBe(trackLabel(39, 12, 3, 12.4, true, false).line2);
    expect(value('track', 'short of its slots')).toBe(trackLabel(39, 12, 3, 0, true, false, true).line2);
    expect(value('track', 'high priority')).toBe(trackLabel(39, 12, 3, 0, true, true).line2);
  });
});
