import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { EXERCISE_FLOOR_PX, type StripForms, type StripWidths, stripLayout } from './stripLayout';

// R2's reference state (Global Constraints), measured with the Keys button still in the strip: the parts that never yield
// 1,285.3 px at 1500 px and over, 1,230.7 px below, a two-digit bell among them; the exercise 183.7 px in full, 74.9 px as the
// scenario's name; the message rate 87.5 px plus its 24 px gap. The order's first breakpoints below are read at these
// widths; OD42 3's strip, the Keys button gone to the rail, is read with M2a's Mesh further down.
const full = { fixed: 1285.3, exercise: 183.7, messageRate: 111.5, mesh: null };
const compact = { fixed: 1230.7, exercise: 74.9, messageRate: 0, mesh: null };

/*
 * M2a's Mesh readout as built, its three forms measured from its twins in Chromium (M2a Task 8): Valley Watch seed 1 at
 * T+04:20 replayed from T+04:21 (the laptop's strip test's state), the MESH row `46, 50, 1, 42, 90` put in the landed frame,
 * in the strip's 13 px Plex Sans. `Mesh 46/50 · 1 group out` 169.97 px, `Mesh 46/50` 92.66 px and the icon form, the glyph
 * and its count `1`, 29.81 px, each with its 24 px gap: amber, 42 s silent, so the attention triangle and its 6 px gap stand
 * before the words, the widest each form can be with one group out. Before 30 s of silence (`quiet`, the MESH row
 * `46, 50, 1, 12, 90`) the triangle is not there: 147.97 and 70.66 px, the icon form's 29.81 the same. They replace the M2a
 * plan's stand-ins, 148.0, 70.7 and about 31 px (each plus 24 px: `{ full: 172, compact: 94.7, icon: 55 }`), which were the
 * quiet words. Every breakpoint and test width below is restated from them (R2).
 */
const mesh = { full: 169.97 + 24, compact: 92.66 + 24, icon: 29.81 + 24 };
const quiet = { full: 147.97 + 24, compact: 70.66 + 24, icon: 29.81 + 24 };

test('without the Mesh: the exercise truncates below 1,581 px and keeps its floor; the message rate never folds at 1500 px or over (R2)', () => {
  expect(EXERCISE_FLOOR_PX).toBe(80);
  expect(stripLayout(1582, full)).toEqual({ exercisePx: 183.7, exercise: 'whole', messageRate: 'shown', mesh: null, short: false });
  expect(stripLayout(1580, full)).toMatchObject({ exercise: 'cut' });
  expect(stripLayout(1580, full).exercisePx).toBeCloseTo(183.2, 6);
  expect(stripLayout(1550, full)).toMatchObject({ messageRate: 'shown', short: false });
  expect(stripLayout(1500, full).exercisePx).toBeCloseTo(103.2, 6);
  expect(stripLayout(1499, compact)).toEqual({ exercisePx: 74.9, exercise: 'whole', messageRate: 'folded', mesh: null, short: false });
  expect(stripLayout(1366, compact)).toEqual({ exercisePx: 74.9, exercise: 'whole', messageRate: 'folded', mesh: null, short: false });
});

// The owner's ruling OD42 3: the Keys button leaves the strip for the rail's foot, its 28 px and its 24 px gap off the parts
// that never yield (R2's 1,285.3 and 1,230.7 px, which count a two-digit bell, less 52: 1,233.3 and 1,178.7 px); and below its
// floor the exercise name leaves the strip, the step after the Mesh's icon-only form, SKEIN's tooltip naming it.
const KEYS_PX = 28 + 24;
const railFull = { ...full, fixed: full.fixed - KEYS_PX };
const railCompact = { ...compact, fixed: compact.fixed - KEYS_PX };

test("the full layout with the Mesh as measured, the Keys button at the rail: the exercise cut below 1,722.5 px, the rate folded below 1,618.8 px, the exercise whole again from 1,611.0 px down, the Mesh compact below 1,507.3 px; either side of each (R2)", () => {
  const w = { ...railFull, mesh };
  expect(railFull.fixed).toBeCloseTo(1233.3, 6);
  // Each breakpoint, the sum of what must fit.
  const firstCut = railFull.fixed + railFull.messageRate + mesh.full + railFull.exercise;
  const rateFolds = railFull.fixed + railFull.messageRate + mesh.full + EXERCISE_FLOOR_PX;
  const wholeAgain = railFull.fixed + mesh.full + railFull.exercise;
  const meshCompacts = railFull.fixed + mesh.full + EXERCISE_FLOOR_PX;
  expect([firstCut, rateFolds, wholeAgain, meshCompacts].map((v) => Math.round(v * 100) / 100)).toEqual([1722.47, 1618.77, 1610.97, 1507.27]);
  // Everything full above the first cut; cut below it, the rate shown down to the exercise's floor.
  expect(stripLayout(firstCut + 1, w)).toEqual({ exercisePx: 183.7, exercise: 'whole', messageRate: 'shown', mesh: 'full', short: false });
  expect(stripLayout(firstCut - 1, w)).toMatchObject({ exercise: 'cut', messageRate: 'shown', mesh: 'full', short: false });
  expect(stripLayout(firstCut - 1, w).exercisePx).toBeCloseTo(182.7, 6);
  expect(stripLayout(rateFolds + 1, w)).toMatchObject({ exercise: 'cut', messageRate: 'shown', mesh: 'full' });
  expect(stripLayout(rateFolds + 1, w).exercisePx).toBeCloseTo(81, 6);
  // The rate folds at 1500 px and over too, only with the exercise at its floor (the carry of 2026-10-06 07:15 (a)): its
  // room goes to the exercise, whole again for 8 px.
  expect(stripLayout(rateFolds - 1, w)).toEqual({ exercisePx: 183.7, exercise: 'whole', messageRate: 'folded', mesh: 'full', short: false });
  expect(stripLayout(wholeAgain + 1, w)).toEqual({ exercisePx: 183.7, exercise: 'whole', messageRate: 'folded', mesh: 'full', short: false });
  expect(stripLayout(wholeAgain - 1, w)).toMatchObject({ exercise: 'cut', messageRate: 'folded', mesh: 'full' });
  expect(stripLayout(wholeAgain - 1, w).exercisePx).toBeCloseTo(182.7, 6);
  // The Mesh compacts only with the rate folded, and only with the exercise at its floor.
  expect(stripLayout(meshCompacts + 1, w)).toMatchObject({ exercise: 'cut', messageRate: 'folded', mesh: 'full' });
  expect(stripLayout(meshCompacts + 1, w).exercisePx).toBeCloseTo(81, 6);
  expect(stripLayout(meshCompacts - 1, w)).toMatchObject({ exercise: 'cut', messageRate: 'folded', mesh: 'compact', short: false });
  expect(stripLayout(meshCompacts - 1, w).exercisePx).toBeCloseTo(meshCompacts - 1 - railFull.fixed - mesh.compact, 6);
  // Its icon form would come below 1,430.0 px, where the compact layout has taken over: the full layout never reaches it.
  expect(railFull.fixed + mesh.compact + EXERCISE_FLOOR_PX).toBeLessThan(1500);
});

test("the compact layout with the Mesh as measured: Valley Watch's name, its own floor, stands whole while the Mesh is full from 1,447.6 px, compact from 1,370.3 px and icon-only from 1,307.4 px; under that it leaves; a longer name truncates to its floor first (R2; OD42 3)", () => {
  const w = { ...railCompact, mesh };
  expect(railCompact.fixed).toBeCloseTo(1178.7, 6);
  const meshFull = railCompact.fixed + mesh.full + railCompact.exercise;
  const meshIcon = railCompact.fixed + mesh.compact + railCompact.exercise;
  const nameGone = railCompact.fixed + mesh.icon + railCompact.exercise;
  expect([meshFull, meshIcon, nameGone].map((v) => Math.round(v * 100) / 100)).toEqual([1447.57, 1370.26, 1307.41]);
  const whole = (form: StripForms['mesh']): StripForms => ({ exercisePx: 74.9, exercise: 'whole', messageRate: 'folded', mesh: form, short: false });
  expect(stripLayout(meshFull + 1, w)).toEqual(whole('full'));
  expect(stripLayout(meshFull - 1, w)).toEqual(whole('compact'));
  expect(stripLayout(meshIcon + 1, w)).toEqual(whole('compact'));
  expect(stripLayout(meshIcon - 1, w)).toEqual(whole('icon'));
  expect(stripLayout(nameGone + 1, w)).toEqual(whole('icon'));
  expect(stripLayout(nameGone - 1, w)).toEqual({ exercisePx: 0, exercise: 'gone', messageRate: 'folded', mesh: 'icon', short: false });
  // A longer scenario name (the radio variant's, 116.5 px) truncates to its 80 px floor before each step: cut beside the full
  // Mesh above 1,452.7 px, the compact from 1,375.4 px, the icon form from 1,312.5 px; gone under it, never a stub.
  const radio = { ...w, exercise: 116.5 };
  const steps = [mesh.full, mesh.compact, mesh.icon].map((m) => railCompact.fixed + m + EXERCISE_FLOOR_PX);
  expect(steps.map((v) => Math.round(v * 100) / 100)).toEqual([1452.67, 1375.36, 1312.51]);
  for (const [i, form] of (['full', 'compact', 'icon'] as const).entries()) {
    const at = stripLayout(steps[i] + 0.5, radio);
    expect([at.exercise, at.mesh, at.short], `${form}, above`).toEqual(['cut', form, false]);
    expect(at.exercisePx).toBeCloseTo(80.5, 6);
  }
  expect(stripLayout(steps[0] - 0.5, radio).mesh).toBe('compact');
  expect(stripLayout(steps[1] - 0.5, radio).mesh).toBe('icon');
  expect(stripLayout(steps[2] - 0.5, radio)).toEqual({ exercisePx: 0, exercise: 'gone', messageRate: 'folded', mesh: 'icon', short: false });
});

// The controller's ruling on M1.5d Task 7's review (carry (b)): each width shows the most that fits, a function of the width
// alone, and the compact layout's short DTG and scenario name free about 55 px for the Mesh here, so just below 1500 px the
// Mesh shows fuller than at 1500 px. No hysteresis: the same width always gives the same forms, whichever way the strip was
// resized.
test('across 1500 px the Mesh shows fuller just below than at 1500 px, at the measured widths: compact at 1500, full from 1499 down to 1,447.6 px with Valley Watch, each a pure function of the width (the non-monotonic ruling)', () => {
  const at1500 = stripLayout(1500, { ...railFull, mesh });
  expect(at1500).toMatchObject({ exercise: 'cut', messageRate: 'folded', mesh: 'compact', short: false });
  expect(at1500.exercisePx).toBeCloseTo(150.04, 6);
  expect(stripLayout(1499, { ...railCompact, mesh })).toEqual({ exercisePx: 74.9, exercise: 'whole', messageRate: 'folded', mesh: 'full', short: false });
  expect(stripLayout(1448, { ...railCompact, mesh })).toMatchObject({ mesh: 'full', exercisePx: 74.9 });
  expect(stripLayout(1447, { ...railCompact, mesh })).toMatchObject({ mesh: 'compact', exercisePx: 74.9 });
  // The same width, the same forms, however often it is asked.
  expect(stripLayout(1500, { ...railFull, mesh })).toEqual(at1500);
});

test("at 1280 px with a two-digit bell and the Mesh as measured (OD42 3): the name gone, the Mesh's icon form, the rate folded, nothing short; 1366, 1499, 1500 and 1550 px pinned too", () => {
  expect(stripLayout(1280, { ...railCompact, mesh })).toEqual({ exercisePx: 0, exercise: 'gone', messageRate: 'folded', mesh: 'icon', short: false });
  // What is left once the name has gone: the parts that never yield and the icon Mesh, 47.5 px inside the padding (the name's
  // own gap, now spare, on top), where the name would have had 47.5 px, under Valley Watch's 74.9.
  expect(1280 - railCompact.fixed - mesh.icon).toBeCloseTo(47.49, 6);
  // Without the Mesh the Keys button's 52 px leave Valley Watch whole at 1280 px: 101.3 px for its 74.9.
  expect(stripLayout(1280, railCompact)).toEqual({ exercisePx: 74.9, exercise: 'whole', messageRate: 'folded', mesh: null, short: false });
  expect(stripLayout(1366, { ...railCompact, mesh })).toEqual({ exercisePx: 74.9, exercise: 'whole', messageRate: 'folded', mesh: 'icon', short: false });
  expect(stripLayout(1499, { ...railCompact, mesh })).toEqual({ exercisePx: 74.9, exercise: 'whole', messageRate: 'folded', mesh: 'full', short: false });
  const at = (width: number) => stripLayout(width, { ...railFull, mesh });
  expect([at(1500), at(1550)].map((f) => [f.exercise, f.messageRate, f.mesh, f.short, Math.round(f.exercisePx * 100) / 100])).toEqual([
    ['cut', 'folded', 'compact', false, 150.04],
    ['cut', 'folded', 'full', false, 122.73],
  ]);
});

test('the quiet Mesh, before 30 s of silence (no attention triangle; the M2a plan\'s stand-ins): the same order at its own breakpoints, pinned at 1280, 1366, 1499, 1500, 1550 and 1600 px (R2)', () => {
  const at = (width: number) => stripLayout(width, width >= 1500 ? { ...railFull, mesh: quiet } : { ...railCompact, mesh: quiet });
  const read = (f: StripForms) => [f.exercise, f.messageRate, f.mesh, f.short, Math.round(f.exercisePx * 100) / 100];
  expect([1280, 1366, 1499, 1500, 1550, 1600].map((w) => read(at(w)))).toEqual([
    ['gone', 'folded', 'icon', false, 0],
    ['whole', 'folded', 'compact', false, 74.9],
    ['whole', 'folded', 'full', false, 74.9],
    ['cut', 'folded', 'full', false, 94.73],
    ['cut', 'folded', 'full', false, 144.73],
    ['cut', 'shown', 'full', false, 83.23],
  ]);
  // Its breakpoints: the rate folds below 1,596.8 px; in the compact layout the Mesh compacts below 1,425.6 px, goes icon-only
  // below 1,348.3 px, and the name leaves below 1,307.4 px, as with the amber Mesh, whose icon form is as wide.
  const bps = [railFull.fixed + railFull.messageRate + quiet.full + EXERCISE_FLOOR_PX, ...[quiet.full, quiet.compact, quiet.icon].map((m) => railCompact.fixed + m + railCompact.exercise)];
  expect(bps.map((v) => Math.round(v * 100) / 100)).toEqual([1596.77, 1425.57, 1348.26, 1307.41]);
  expect(read(at(bps[0] + 1))[1]).toBe('shown');
  expect(read(at(bps[0] - 1))[1]).toBe('folded');
  for (const [i, [over, under]] of [['full', 'compact'], ['compact', 'icon'], ['icon', 'icon']].entries()) {
    expect([at(bps[i + 1] + 1).mesh, at(bps[i + 1] - 1).mesh], `${over} to ${under}`).toEqual([over, under]);
  }
  expect(at(bps[3] - 1).exercise).toBe('gone');
});

test("the order holds with the name's step last: it truncates to its floor, the rate folds, the Mesh compacts, then goes icon-only, then the name leaves; never a stub under its floor (OD42 3; R2)", () => {
  // At 1,305.6 px, R2's old short edge (Valley Watch at its own 74.9 px floor with the Keys button in the strip): whole now.
  expect(stripLayout(1305.6, railCompact)).toEqual({ exercisePx: 74.9, exercise: 'whole', messageRate: 'folded', mesh: null, short: false });
  // With the Mesh there, its icon form leaves 73.1 px, under the name's 74.9: the name leaves rather than standing cut.
  expect(stripLayout(1305.6, { ...railCompact, mesh })).toMatchObject({ exercisePx: 0, exercise: 'gone', mesh: 'icon', short: false });
  // Without the Mesh the rate's fold is the last step before the name leaves.
  expect(stripLayout(railCompact.fixed + 79.5, { ...railCompact, exercise: 116.5 })).toMatchObject({ exercisePx: 0, exercise: 'gone', mesh: null });
  // Short, a finding and never a layout, only once even the name's going leaves the strip overrun.
  expect(stripLayout(railCompact.fixed + mesh.icon - 0.5, { ...railCompact, mesh })).toMatchObject({ exercise: 'gone', mesh: 'icon', short: true });
  expect(stripLayout(railCompact.fixed + mesh.icon + 0.5, { ...railCompact, mesh })).toMatchObject({ exercise: 'gone', mesh: 'icon', short: false });
  expect(stripLayout(1000, railCompact)).toMatchObject({ exercisePx: 0, exercise: 'gone', short: true });
});

test('every width from 1,000 to 1,900 px, either layout, with the Mesh amber, quiet or absent: each part gives way only in R2\'s order and only when its fuller form leaves the exercise under its floor; the forms fit unless short; no part but the exercise narrower than its form; never fuller at a narrower width within a layout (R2)', () => {
  const step = (f: StripForms) => (f.exercise === 'gone' ? 5 : f.mesh === 'icon' ? 4 : f.mesh === 'compact' ? 3 : f.messageRate === 'folded' ? 2 : 1);
  const meshPx = (w: StripWidths, f: StripForms) => (w.mesh === null || f.mesh === null ? 0 : w.mesh[f.mesh]);
  for (const m of [mesh, quiet, null]) {
    for (const base of [railFull, { ...railFull, exercise: 225.2 }, railCompact, { ...railCompact, exercise: 116.5 }]) {
      const w: StripWidths = { ...base, mesh: m };
      const floor = Math.min(EXERCISE_FLOOR_PX, w.exercise);
      const room = (rate: number, meshW: number, width: number) => width - w.fixed - rate - meshW;
      let last = 5;
      for (let width = 1000; width <= 1900; width += 0.25) {
        const f = stripLayout(width, w);
        const what = `${m === null ? 'no' : m === mesh ? 'amber' : 'quiet'} Mesh, exercise ${w.exercise}, ${width} px`;
        // The exercise: whole at its natural width, cut no narrower than its floor, or gone with no width.
        if (f.exercise === 'whole') expect(f.exercisePx, what).toBe(w.exercise);
        if (f.exercise === 'cut') expect(f.exercisePx >= floor && f.exercisePx < w.exercise, what).toBe(true);
        if (f.exercise === 'gone') expect([f.exercisePx, f.messageRate, f.mesh], what).toEqual([0, 'folded', m === null ? null : 'icon']);
        // The Mesh short of its full form only with the rate folded; present exactly when measured.
        expect(f.mesh === null, what).toBe(m === null);
        if (f.mesh === 'compact' || f.mesh === 'icon') expect(f.messageRate, what).toBe('folded');
        // Each part gave way only because its fuller form would leave the exercise under its floor.
        if (f.messageRate === 'folded' && w.messageRate > 0) expect(room(w.messageRate, m?.full ?? 0, width) < floor, what).toBe(true);
        if (f.mesh === 'compact') expect(room(0, m!.full, width) < floor, what).toBe(true);
        if (f.mesh === 'icon') expect(room(0, m!.compact, width) < floor, what).toBe(true);
        if (f.exercise === 'gone') expect(room(0, m?.icon ?? 0, width) < floor, what).toBe(true);
        // What stands fits, unless the finding says it does not.
        const used = w.fixed + (f.messageRate === 'shown' ? w.messageRate : 0) + meshPx(w, f) + f.exercisePx;
        expect(f.short || used <= width + 1e-9, what).toBe(true);
        expect(f.short, what).toBe(f.exercise === 'gone' && room(0, m?.icon ?? 0, width) < 0);
        // Wider never shows less: the step taken never rises with the width.
        expect(step(f) <= last, what).toBe(true);
        last = step(f);
      }
    }
  }
});

// The strip's width is the viewport's, which no form changes; a part's is not: the exercise's moves with the forms, so an
// observer on the parts measures its own layout again (a resize loop). Words that change are read by a MutationObserver on
// the strip, never by a part's size, the Mesh's twins' among them. Checked in the source, the strip's two observers being the
// strip's alone; the words' text changes (React writes a text node's value) among what is observed; a face's load heard, and
// unheard on cleanup.
test('the strip measures itself alone: one ResizeObserver, on the strip, and the words observed on the strip, their text too; no part observed; a face loading heard (R2; a resize loop; Task 7 review m-1, m-7)', () => {
  const source = readFileSync(new URL('./Hud.tsx', import.meta.url), 'utf8');
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  expect(code.match(/new ResizeObserver\(/g)).toHaveLength(1);
  expect(code.match(/new MutationObserver\(/g)).toHaveLength(1);
  expect([...code.matchAll(/\.observe\(([^,)]+)/g)].map((m) => m[1].trim())).toEqual(['strip', 'strip']);
  expect(code).toMatch(/words\.observe\(strip, \{ subtree: true, childList: true, characterData: true \}\);/);
  expect(code).toMatch(/document\.fonts\.addEventListener\('loadingdone', measure\);/);
  expect(code).toMatch(/document\.fonts\.removeEventListener\('loadingdone', measure\);/);
  // The strip is the header's own element, handed to the hook by its ref.
  expect(code).toMatch(/<header className="status-strip" ref=\{stripRef\}/);
  expect(code).toMatch(/const \{ stripRef, [^}]*\} = useStripForms\(/);
  // The Mesh's forms go to the one rule, read from its twins in the strip; no stand-in and no `null` for it while it shows.
  expect(code).toMatch(/stripLayout\(strip\.clientWidth, \{ fixed, exercise: natural, messageRate, mesh \}\)/);
  expect(code).toMatch(/strip\.querySelector<HTMLElement>\(`:scope > \.mesh-twin\[data-form="\$\{form\}"\]`\)/);
});
