/*
 * Area priorities as the operator reads them (cold visitor #11): the one place the view maps an
 * area's weight to its displayed rank. React-free, so the labels, the draw form and the tests share it.
 *
 * The engine weighs a mission area by a relative weight (`MissionArea::priority`): the committed
 * scenarios and the draw tool use 1 and 2, and the higher weight counts for more. Operations rank
 * priorities the other way round, P1 the highest, so the view ranks the weights in use, highest
 * first: weight 2 displays as P1 and weight 1 as P2. The engine's weights and the scenario files are
 * unchanged; the WHY panel's arithmetic shows the weight itself (`weight 2.0 × …`).
 */

/** The area weights in use, highest first: those of the committed scenarios and the draw form. */
export const AREA_WEIGHTS = [2, 1] as const;

/** Each rank's word in the draw form, by rank. */
const RANK_NAMES = ['high', 'normal'] as const;

/** A displayed area priority: the weight the engine takes, its rank (`P1`) and its word (`high`). */
export interface AreaPriority {
  weight: number;
  label: string;
  name: string;
}

/** The ranks the operator chooses from, P1 first. */
export const AREA_PRIORITIES: readonly AreaPriority[] = AREA_WEIGHTS.map((weight, i) => ({
  weight,
  label: `P${i + 1}`,
  name: RANK_NAMES[i],
}));

/**
 * A drawn area's weight until the operator lowers it: the highest rank, P1 (high), the engine's
 * weight 2 that the draw form sent at M1c. The input is a *priority* watch area (spec §7.5), and
 * placing one far from the team should draw drones to it.
 */
export const DEFAULT_AREA_WEIGHT: number = AREA_WEIGHTS[0];

/**
 * An area weight's displayed rank: `P1` for the highest weight in use, `P2` for the next. A weight
 * outside those in use (a hand-written scenario) shows as its weight, so no rank is invented.
 */
export function priorityLabel(weight: number): string {
  return AREA_PRIORITIES.find((p) => p.weight === weight)?.label ?? `weight ${weight}`;
}
