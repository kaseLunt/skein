import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { EXERCISE_FLOOR_PX, stripLayout } from './stripLayout';

// R2's reference state (Global Constraints): the parts that never yield 1,285.3 px at 1500 px and over, 1,230.7 px below;
// the exercise 183.7 px in full, 74.9 px as the scenario's name; the message rate 87.5 px plus its 24 px gap; M2a's Mesh
// 148.0 px, 70.7 px or about 31 px (its icon-only form), each plus a 24 px gap: M2a's widths, to be re-measured.
const full = { fixed: 1285.3, exercise: 183.7, messageRate: 111.5, mesh: null };
const compact = { fixed: 1230.7, exercise: 74.9, messageRate: 0, mesh: null };
const mesh = { full: 172, compact: 94.7, icon: 55 };

test('without the Mesh: the exercise truncates below 1,581 px and keeps its floor; the message rate never folds at 1500 px or over (R2)', () => {
  expect(EXERCISE_FLOOR_PX).toBe(80);
  expect(stripLayout(1582, full)).toEqual({ exercisePx: 183.7, messageRate: 'shown', mesh: null, short: false });
  expect(stripLayout(1580, full).exercisePx).toBeCloseTo(183.2, 6);
  expect(stripLayout(1550, full)).toMatchObject({ messageRate: 'shown', short: false });
  expect(stripLayout(1500, full).exercisePx).toBeCloseTo(103.2, 6);
  expect(stripLayout(1499, compact)).toEqual({ exercisePx: 74.9, messageRate: 'folded', mesh: null, short: false });
  expect(stripLayout(1366, compact)).toEqual({ exercisePx: 74.9, messageRate: 'folded', mesh: null, short: false });
});

test("with M2a's Mesh: the exercise to its floor, then the message rate folds, then the Mesh compacts, then its icon-only form, at R2's widths", () => {
  const w = { ...full, mesh };
  expect(stripLayout(1754, w)).toMatchObject({ exercisePx: 183.7, messageRate: 'shown', mesh: 'full' });
  expect(stripLayout(1752, w)).toMatchObject({ messageRate: 'shown', mesh: 'full' });
  expect(stripLayout(1752, w).exercisePx).toBeCloseTo(183.2, 6);
  expect(stripLayout(1650, w)).toMatchObject({ messageRate: 'shown', mesh: 'full', short: false });
  expect(stripLayout(1648, w)).toMatchObject({ messageRate: 'folded', mesh: 'full', exercisePx: 183.7 });
  expect(stripLayout(1539, w)).toMatchObject({ messageRate: 'folded', mesh: 'full', short: false });
  expect(stripLayout(1537, w)).toMatchObject({ messageRate: 'folded', mesh: 'compact', short: false });
  // Below 1500 px, all compact: the Mesh takes its icon-only form below 1,406 px with the exercise at its floor; at 1366 the
  // exercise is left its floor, and a longer scenario name (the radio variant's, 116.5 px) truncates, whole on its tooltip.
  const c = { ...compact, exercise: 116.5, mesh };
  expect(stripLayout(1407, c)).toMatchObject({ mesh: 'compact', short: false });
  expect(stripLayout(1405, c)).toMatchObject({ mesh: 'icon', short: false, exercisePx: 116.5 });
  expect(stripLayout(1366, c)).toMatchObject({ mesh: 'icon', short: false });
  expect(stripLayout(1366, c).exercisePx).toBeCloseTo(80.3, 6);
});

// The controller's ruling on the Task 7 review's m-6: each width shows the most that fits, a function of the width alone,
// and the compact layout's short DTG and scenario name free about 163 px, so just below 1500 px the Mesh shows fuller than at
// 1500 px. No hysteresis: the same width always gives the same forms, whichever way the strip was resized.
test("across 1500 px the Mesh may show fuller below than at 1500 px: compact at 1500, full from 1499 down to 1,477.6 px with Valley Watch's name, at R2's widths (the m-6 ruling)", () => {
  expect(stripLayout(1500, { ...full, mesh })).toMatchObject({ messageRate: 'folded', mesh: 'compact', short: false });
  const valleyWatch = { ...compact, mesh };
  expect(stripLayout(1499, valleyWatch)).toEqual({ exercisePx: 74.9, messageRate: 'folded', mesh: 'full', short: false });
  expect(stripLayout(1478, valleyWatch)).toMatchObject({ mesh: 'full', exercisePx: 74.9 });
  expect(stripLayout(1477, valleyWatch)).toMatchObject({ mesh: 'compact', exercisePx: 74.9 });
});

test('short only when even the last form leaves the exercise under its floor, a finding and never a layout; a name narrower than the floor stands whole while it fits (R2)', () => {
  // Below 1,305.6 px the compact strip leaves Valley Watch under its floor (74.9 px, narrower than 80, is its own
  // threshold; a name of 80 px or more goes under below 1,310.7 px): everything else has already given way.
  const narrow = stripLayout(1300, compact);
  expect(narrow).toMatchObject({ messageRate: 'folded', mesh: null, short: true });
  expect(narrow.exercisePx).toBeCloseTo(69.3, 6);
  // With the Mesh, its icon-only form is the last before short.
  const meshNarrow = stripLayout(1300, { ...compact, mesh });
  expect(meshNarrow).toMatchObject({ messageRate: 'folded', mesh: 'icon', short: true });
  expect(meshNarrow.exercisePx).toBeCloseTo(14.3, 6);
  // The exercise never takes a negative width, however narrow the strip.
  expect(stripLayout(1000, compact)).toMatchObject({ exercisePx: 0, short: true });
  // A name narrower than the floor (60 px) stands whole with 69.3 px left: nothing folds for it, and it is not short.
  expect(stripLayout(1300, { ...compact, exercise: 60 })).toEqual({ exercisePx: 60, messageRate: 'folded', mesh: null, short: false });
  // Without the Mesh, the full layout's message rate folds only where the exercise would go under its floor, below
  // 1,285.3 + 111.5 + 80 = 1,476.8 px (a width the compact layout takes first today): then the exercise stands whole again.
  expect(stripLayout(1477, full)).toMatchObject({ messageRate: 'shown', short: false });
  expect(stripLayout(1477, full).exercisePx).toBeCloseTo(80.2, 6);
  expect(stripLayout(1476, full)).toEqual({ exercisePx: 183.7, messageRate: 'folded', mesh: null, short: false });
});

// The strip's width is the viewport's, which no form changes; a part's is not: the exercise's moves with the forms, so an
// observer on the parts measures its own layout again (a resize loop). Words that change are read by a MutationObserver on
// the strip, never by a part's size. Checked in the source, the strip's two observers being the strip's alone; the words'
// text changes (React writes a text node's value) among what is observed; a face's load heard, and unheard on cleanup.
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
});
