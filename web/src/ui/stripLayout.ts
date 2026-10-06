/*
 * The status strip's crowding rule (R2, the controller's ruling; one rule for M1.5d and the M2a UI lane): when the strip
 * lacks room its parts give way in one order. The exercise name truncates, down to its floor; then the message rate folds
 * into the fleet's tooltip and leaves the row; then M2a's Mesh readout takes its compact form, then its icon-only form (the
 * glyph and the count of groups out, its words on its tooltip and its live region). The bell, `T+`, the DTG and
 * every other part never shrink (the DTG compacts below 1500 px, as the strip's compact layout always has). Pure: the strip
 * measures, this decides. Each width shows the most that fits there, a function of the width alone with no memory of the
 * last, so no answer feeds back into the next reading (no resize loop). So the Mesh may show fuller just below 1500 px than
 * at it: the compact layout's short DTG and scenario name free width (at R2's widths, compact at 1500 px, full from 1499
 * down to 1,477.6 px).
 */

/** The exercise name never truncates below this, px: `Valley W…`; the scenario's own name below 1500 px while room allows. */
export const EXERCISE_FLOOR_PX = 80;

/** The strip's measured widths, px. */
export interface StripWidths {
  /** The parts that never yield, with their gaps and the strip's padding. */
  fixed: number;
  /** The exercise name's natural width (its full name at 1500 px and over, the scenario's name below). */
  exercise: number;
  /** The message rate with its gap while it may show; 0 where it always folds (below 1500 px). */
  messageRate: number;
  /** M2a's Mesh readout with its gap, in its full, compact and icon-only forms (M2a measures them); null before M2a. */
  mesh: { full: number; compact: number; icon: number } | null;
}

/** Each yielding part's form, and whether even the last form left the exercise under its floor (a finding, never a layout). */
export interface StripForms {
  exercisePx: number;
  messageRate: 'shown' | 'folded';
  mesh: 'full' | 'compact' | 'icon' | null;
  short: boolean;
}

/** The strip's forms at `width` px (R2). */
export function stripLayout(width: number, w: StripWidths): StripForms {
  const room = (rate: number, mesh: number) => width - w.fixed - rate - mesh;
  const forms = (rate: 'shown' | 'folded', mesh: StripForms['mesh'], left: number): StripForms => ({
    exercisePx: Math.max(0, Math.min(w.exercise, left)),
    messageRate: rate,
    mesh,
    short: left < Math.min(EXERCISE_FLOOR_PX, w.exercise),
  });
  const meshFull = w.mesh ? 'full' : null;
  // 1. Everything in its full form; the exercise takes what is left, down to its floor.
  const first = room(w.messageRate, w.mesh?.full ?? 0);
  if (first >= Math.min(EXERCISE_FLOOR_PX, w.exercise)) return forms(w.messageRate > 0 ? 'shown' : 'folded', meshFull, first);
  // 2. The message rate folds.
  const second = room(0, w.mesh?.full ?? 0);
  if (!w.mesh || second >= Math.min(EXERCISE_FLOOR_PX, w.exercise)) return forms('folded', meshFull, second);
  // 3. The Mesh compacts.
  const third = room(0, w.mesh.compact);
  if (third >= Math.min(EXERCISE_FLOOR_PX, w.exercise)) return forms('folded', 'compact', third);
  // 4. The Mesh takes its icon-only form: the glyph and the count of groups out; its words on its tooltip and live region.
  return forms('folded', 'icon', room(0, w.mesh.icon));
}
