/*
 * The status strip's crowding rule (R2, the controller's ruling; one rule for M1.5d and the M2a UI lane; its last step the
 * owner's ruling OD42 3): when the strip lacks room its parts give way in one order. The exercise name truncates, down to
 * its floor; then the message rate folds into the fleet's tooltip and leaves the row; then M2a's Mesh readout takes its
 * compact form, then its icon-only form (the glyph and the count of groups out, its full words on its tooltip and as its
 * accessible name); then the exercise name leaves the strip, never standing as a stub under its floor: SKEIN's tooltip
 * names it, and it is still read out. The bell, `T+`, the DTG and every other part never shrink (the DTG compacts below
 * 1500 px, as the strip's compact layout always has). Pure: the strip measures, this decides. Each width shows the most
 * that fits there, a function of the width alone with no memory of the last, so no answer feeds back into the next reading
 * (no resize loop). So the Mesh may show fuller just below 1500 px than at it: the compact layout's short DTG and scenario
 * name free width (at R2's reference widths with the Mesh as measured, amber with a group out: compact at 1500 px, full
 * from 1499 down to 1,447.6 px; `stripLayout.test.ts`).
 */

/** The exercise name never truncates below this, px: `Valley W…`; the scenario's own name below 1500 px while room allows. */
export const EXERCISE_FLOOR_PX = 80;

/** The strip's measured widths, px. */
export interface StripWidths {
  /** The parts that never yield, with their gaps (the exercise's own among them) and the strip's padding. */
  fixed: number;
  /** The exercise name's natural width (its full name at 1500 px and over, the scenario's name below). */
  exercise: number;
  /** The message rate with its gap while it may show; 0 where it always folds (below 1500 px). */
  messageRate: number;
  /** M2a's Mesh readout with its gap, in its full, compact and icon-only forms (M2a measures them); null before M2a. */
  mesh: { full: number; compact: number; icon: number } | null;
}

/** Each yielding part's form. */
export interface StripForms {
  /** The exercise name's width, px: its natural width while whole, at least its floor while cut, 0 once it has left. */
  exercisePx: number;
  /** The exercise name whole, cut behind an ellipsis to `exercisePx`, or gone from the row (OD42 3). */
  exercise: 'whole' | 'cut' | 'gone';
  messageRate: 'shown' | 'folded';
  mesh: 'full' | 'compact' | 'icon' | null;
  /**
   * A finding, never a layout: even with every form taken and the name gone, the parts left overrun the strip into its
   * padding. `fixed` counts the name's own gap, spare once it has gone, so the finding errs that gap early.
   */
  short: boolean;
}

/** The strip's forms at `width` px (R2; OD42 3). */
export function stripLayout(width: number, w: StripWidths): StripForms {
  const floor = Math.min(EXERCISE_FLOOR_PX, w.exercise);
  const room = (rate: number, mesh: number) => width - w.fixed - rate - mesh;
  const forms = (rate: 'shown' | 'folded', mesh: StripForms['mesh'], left: number): StripForms => ({
    exercisePx: Math.min(w.exercise, left),
    exercise: left < w.exercise ? 'cut' : 'whole',
    messageRate: rate,
    mesh,
    short: false,
  });
  const meshFull = w.mesh ? 'full' : null;
  // 1. Everything in its full form; the exercise takes what is left, down to its floor.
  const first = room(w.messageRate, w.mesh?.full ?? 0);
  if (first >= floor) return forms(w.messageRate > 0 ? 'shown' : 'folded', meshFull, first);
  // 2. The message rate folds.
  const second = room(0, w.mesh?.full ?? 0);
  if (second >= floor) return forms('folded', meshFull, second);
  if (w.mesh) {
    // 3. The Mesh compacts.
    const third = room(0, w.mesh.compact);
    if (third >= floor) return forms('folded', 'compact', third);
    // 4. The Mesh takes its icon-only form: the glyph and the count of groups out; its full words on its tooltip and as its
    // accessible name.
    const fourth = room(0, w.mesh.icon);
    if (fourth >= floor) return forms('folded', 'icon', fourth);
  }
  // 5. The exercise name leaves the strip (OD42 3): SKEIN's tooltip names it, and the strip still reads it out.
  return { exercisePx: 0, exercise: 'gone', messageRate: 'folded', mesh: w.mesh ? 'icon' : null, short: room(0, w.mesh?.icon ?? 0) < 0 };
}
