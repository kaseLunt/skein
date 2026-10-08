import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { EXERCISE_FLOOR_PX, stripLayout } from './stripLayout';

// R2's reference state (Global Constraints), measured with the Keys button still in the strip: the parts that never yield
// 1,285.3 px at 1500 px and over, 1,230.7 px below, a two-digit bell among them; the exercise 183.7 px in full, 74.9 px as the
// scenario's name; the message rate 87.5 px plus its 24 px gap; M2a's Mesh 148.0 px, 70.7 px or about 31 px (its icon-only
// form), each plus a 24 px gap: the M2a plan's widths, to be re-measured by the lane. The order's breakpoints below are read
// at these widths; OD42 3's strip, the Keys button gone to the rail, is read further down.
const full = { fixed: 1285.3, exercise: 183.7, messageRate: 111.5, mesh: null };
const compact = { fixed: 1230.7, exercise: 74.9, messageRate: 0, mesh: null };
const mesh = { full: 172, compact: 94.7, icon: 55 };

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
  expect(stripLayout(1499, valleyWatch)).toEqual({ exercisePx: 74.9, exercise: 'whole', messageRate: 'folded', mesh: 'full', short: false });
  expect(stripLayout(1478, valleyWatch)).toMatchObject({ mesh: 'full', exercisePx: 74.9 });
  expect(stripLayout(1477, valleyWatch)).toMatchObject({ mesh: 'compact', exercisePx: 74.9 });
});

test('the name leaves once even the last form would leave it under its floor, never a stub; a name narrower than the floor stands whole while it fits; short only when the parts left overrun the strip (R2; OD42 3)', () => {
  // Below 1,305.6 px the compact strip would leave Valley Watch under its floor (74.9 px, narrower than 80, is its own
  // threshold; a name of 80 px or more goes under below 1,310.7 px): everything else has already given way, so it leaves,
  // where R2 left it standing cut to 69.3 px and called the strip short.
  expect(stripLayout(1300, compact)).toEqual({ exercisePx: 0, exercise: 'gone', messageRate: 'folded', mesh: null, short: false });
  // With the Mesh, its icon-only form is the last before the name leaves (R2 left a 14.3 px stub).
  expect(stripLayout(1300, { ...compact, mesh })).toEqual({ exercisePx: 0, exercise: 'gone', messageRate: 'folded', mesh: 'icon', short: false });
  // The exercise never takes a negative width, however narrow the strip; once the parts left overrun it, a finding.
  expect(stripLayout(1000, compact)).toMatchObject({ exercisePx: 0, exercise: 'gone', short: true });
  // A name narrower than the floor (60 px) stands whole with 69.3 px left: nothing folds for it, and it stays.
  expect(stripLayout(1300, { ...compact, exercise: 60 })).toEqual({ exercisePx: 60, exercise: 'whole', messageRate: 'folded', mesh: null, short: false });
  // Without the Mesh, the full layout's message rate folds only where the exercise would go under its floor, below
  // 1,285.3 + 111.5 + 80 = 1,476.8 px (a width the compact layout takes first today): then the exercise stands whole again.
  expect(stripLayout(1477, full)).toMatchObject({ messageRate: 'shown', exercise: 'cut', short: false });
  expect(stripLayout(1477, full).exercisePx).toBeCloseTo(80.2, 6);
  expect(stripLayout(1476, full)).toEqual({ exercisePx: 183.7, exercise: 'whole', messageRate: 'folded', mesh: null, short: false });
});

// The owner's ruling OD42 3: the Keys button leaves the strip for the rail's foot, its 28 px and its 24 px gap off the parts
// that never yield (R2's 1,285.3 and 1,230.7 px, which count a two-digit bell, less 52: 1,233.3 and 1,178.7 px); and below its
// floor the exercise name leaves the strip, the step after the Mesh's icon-only form, SKEIN's tooltip naming it.
const KEYS_PX = 28 + 24;
const railFull = { ...full, fixed: full.fixed - KEYS_PX };
const railCompact = { ...compact, fixed: compact.fixed - KEYS_PX };

test("at 1280 px with a two-digit bell and the M2a plan's Mesh (148.0, 70.7 and about 31 px, each with its 24 px gap; a stand-in until the lane measures its own): every form taken, the name gone, and nothing in the strip's padding (OD42 3)", () => {
  const at = stripLayout(1280, { ...railCompact, mesh });
  expect(at).toEqual({ exercisePx: 0, exercise: 'gone', messageRate: 'folded', mesh: 'icon', short: false });
  // What is left once the name has gone: the parts that never yield and the icon Mesh, 46.3 px inside the padding (the name's
  // own gap, now spare, on top), where the name would have had 46.3 px, under Valley Watch's 74.9.
  expect(1280 - railCompact.fixed - mesh.icon).toBeCloseTo(46.3, 6);
  // Without the Mesh the Keys button's 52 px leave Valley Watch whole at 1280 px: 101.3 px for its 74.9.
  expect(stripLayout(1280, railCompact)).toEqual({ exercisePx: 74.9, exercise: 'whole', messageRate: 'folded', mesh: null, short: false });
});

test("the order holds with the name's step last: it truncates to its floor, the rate folds, the Mesh compacts, then goes icon-only, then the name leaves; never a stub under its floor (OD42 3; R2)", () => {
  // At 1,305.6 px, R2's old short edge (Valley Watch at its own 74.9 px floor with the Keys button in the strip): whole now.
  expect(stripLayout(1305.6, railCompact)).toEqual({ exercisePx: 74.9, exercise: 'whole', messageRate: 'folded', mesh: null, short: false });
  // With the Mesh there, its icon form leaves 71.9 px, under the name's 74.9: the name leaves rather than standing cut.
  expect(stripLayout(1305.6, { ...railCompact, mesh })).toMatchObject({ exercisePx: 0, exercise: 'gone', mesh: 'icon', short: false });
  // A longer name (the radio variant's, 116.5 px) truncates to its floor beside the icon Mesh, its tooltip and SKEIN's naming it;
  // half a pixel under its floor, it leaves.
  const radio = { ...railCompact, exercise: 116.5, mesh };
  const cut = stripLayout(railCompact.fixed + mesh.icon + 80.5, radio);
  expect(cut).toMatchObject({ exercise: 'cut', mesh: 'icon' });
  expect(cut.exercisePx).toBeCloseTo(80.5, 6);
  expect(stripLayout(railCompact.fixed + mesh.icon + 79.5, radio)).toMatchObject({ exercisePx: 0, exercise: 'gone', mesh: 'icon' });
  // Without the Mesh the rate's fold is the last step before the name leaves.
  expect(stripLayout(railCompact.fixed + 79.5, { ...railCompact, exercise: 116.5 })).toMatchObject({ exercisePx: 0, exercise: 'gone', mesh: null });
  // Short, a finding and never a layout, only once even the name's going leaves the strip overrun.
  expect(stripLayout(1000, railCompact)).toMatchObject({ exercisePx: 0, exercise: 'gone', short: true });
});

test('at 1600 px everything stands in its full form without the Mesh; with it, the rate and the full Mesh stay and the name is cut above its floor (OD42 3)', () => {
  expect(stripLayout(1600, railFull)).toEqual({ exercisePx: 183.7, exercise: 'whole', messageRate: 'shown', mesh: null, short: false });
  const withMesh = stripLayout(1600, { ...railFull, mesh });
  expect(withMesh).toMatchObject({ exercise: 'cut', messageRate: 'shown', mesh: 'full', short: false });
  expect(withMesh.exercisePx).toBeCloseTo(83.2, 6);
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
