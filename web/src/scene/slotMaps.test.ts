import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ACTIVITY_CODE } from '../transport/frame';
import { altitudeAmplifier, droneLabel, trackLabel } from '../ui/labels';
import { SLOT_MAPS, type SlotMap, slotBox } from './slotMaps';
import { BOX_PX, SYMBOLS, type Point, type Shape, cellOf, droneCell, trackCell } from './symbolGeometry';

const C = BOX_PX / 2;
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

describe('the slot maps (design §4.5, TR1 for every symbol)', () => {
  test('no slot value has two owners on one symbol; a condition may own several', () => {
    for (const m of SLOT_MAPS) {
      const owned = m.conditions.map((c) => `${c.slot}=${c.value}`);
      expect(new Set(owned).size, m.symbol).toBe(owned.length);
    }
  });

  test('live conditions are drawn now; reserved ones, a later slice’s, have no cell until they land (S5)', () => {
    for (const m of SLOT_MAPS) {
      for (const c of m.conditions) {
        const live = c.since === 'M1' || c.since === 'M1.5';
        expect(live || c.cell === null, `${m.symbol}: ${c.name}`).toBe(true);
        if (live && c.drawnBy === 'atlas') expect(c.cell, `${m.symbol}: ${c.name}`).not.toBeNull();
      }
    }
    expect(SLOT_MAPS.find((m) => m.symbol === 'drone')!.conditions.find((c) => c.name === 'no contact')).toMatchObject({ slot: 'ne', since: 'M2a', cell: null });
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
        expect(key(x.attention) === key(b.attention), what).toBe(true);
        if (c.slot === 'fill' || c.slot === 'frame') {
          // The same outline, its fill or its weight changed; any other shape added lies inside it (idle's center dot).
          const outline = key(b.shapes[0].points);
          expect(key(x.shapes[0].points) === outline, what).toBe(true);
          expect(removed.every((s) => key(s.points) === outline), what).toBe(true);
          const marks = added.filter((s) => key(s.points) !== outline);
          expect(added.length > 0 && marks.every((s) => s.points.every((p) => inside(box, p))), what).toBe(true);
          // Inside the outline itself, its ink clear of the outline's: a mark that touches the frame changes the frame.
          expect(marks.every((s) => clearInside(b.shapes[0], s)), what).toBe(true);
        } else {
          // A badge or the outer frame: shapes added, all inside the slot, none taken away.
          expect([added.length > 0, removed.length], what).toEqual([true, 0]);
          expect(added.every((s) => s.points.every((p) => inside(box, p))), what).toBe(true);
          if (c.slot === 'outer') expect(added.every((s) => s.points.every(([px, py]) => Math.hypot(px - C, py - C) > 9)), what).toBe(true);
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
      ['drone', 'no contact', 'ne', 'slashed ring', 'M2a', 'atlas'],
      ['drone', 'degraded', 'ne', 'wave with a bar', 'M2b', 'atlas'],
      ['drone', 'silent', 'tone', 'friendly at 0.78 luminance', 'M2a', 'tint'],
      ['drone', 'climbed', 'altitude', 'open up-chevron', 'M2c', 'label'],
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
      ['track: unheld', 'fill', 'track-unheld-mark', null],
      ['track: held (custody)', 'fill', 'track-held-mark', 'track-unheld-mark'],
      ['track: needs attention', 'mark', 'track-held-mark', 'track-held'],
      ['track: high priority', 'outer', 'track-held-high', 'track-held'],
      ['ghost: true vehicle, tracked', 'frame', 'ghost', null],
      ['ghost: true vehicle, not in the picture', 'frame', 'ghost-untracked', 'ghost'],
      ['station: ground station', 'frame', 'ground-station', null],
      ['lost: lost track', 'frame', 'lost', null],
    ]);
    // Seven against a base: the readability suite's sprite check counts the same seven.
    expect(drawn.filter((d) => d[3] !== null)).toHaveLength(7);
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
    const drone: [string, number[]][] = [
      ['drone fill', slotBox('fill', custody, search)],
      ['drone nw', slotBox('nw', handover, custody)],
      ['drone ne', slotBox('ne', search, search)],
    ];
    const track: [string, number[]][] = [
      ['track fill', slotBox('fill', heldMark, unheldMark)],
      ['track mark', slotBox('mark', heldMark, held)],
    ];
    for (const group of [drone, track]) {
      for (const [i, [a, ba]] of group.entries()) for (const [b, bb] of group.slice(i + 1)) expect(overlap(ba, bb), `${a} and ${b}`).toBe(false);
    }
  });

  test('the sprite check stays out of the main chunk without moving three.js: its module imports neither three nor the atlas by value (Bundle)', () => {
    // A value import of `symbolAtlas.ts` (and so of three) from the lazily loaded module makes the bundler move three and the
    // symbol modules out of `index-*.js` into a shared chunk the page loads at start: 3.5 kB more gzip, and a chunk the
    // bundle loop, which reads `index-*`, does not count. The page hands the atlas builder in (`main.tsx`).
    const source = readFileSync(new URL('./slotSprites.ts', import.meta.url), 'utf8');
    const imports = [...source.matchAll(/^import\s+(?:(type\s+)?[^;]*?from\s+)?'([^']+)'/gm)].map((m) => [m[2], m[1] !== undefined]);
    expect(imports.filter(([from, typeOnly]) => !typeOnly && (from === 'three' || from === './symbolAtlas'))).toEqual([]);
    expect(imports.length).toBeGreaterThan(0);
  });

  test("the label rows' values are the labels' own words, where the label is drawn today (C14)", () => {
    const value = (symbol: SlotMap['symbol'], name: string) => SLOT_MAPS.find((m) => m.symbol === symbol)!.conditions.find((c) => c.name === name && c.slot === 'line2')!.value;
    expect(value('drone', 'handing over')).toBe(droneLabel(12, ACTIVITY_CODE.Handover, 180, 'mid')!.line2);
    expect(value('drone', 'altitude')).toBe(altitudeAmplifier(180));
    expect(value('track', 'unheld')).toBe(trackLabel(39, 12, 3, 0, false, false).line2);
    expect(value('track', 'stale (not measured for 10 s)')).toBe(trackLabel(39, 12, 3, 12.4, true, false).line2);
    expect(value('track', 'short of its slots')).toBe(trackLabel(39, 12, 3, 0, true, false, true).line2);
    expect(value('track', 'high priority')).toBe(trackLabel(39, 12, 3, 0, true, true).line2);
  });
});
