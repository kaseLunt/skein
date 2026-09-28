/**
 * A seek's target in the run: rounded to a whole tick, and clamped to the run's first and last
 * ticks (0 for a target that is not a number). The worker lands a seek there, and the view shows it.
 */
export function clampTick(tick: number, duration: number): number {
  if (!Number.isFinite(tick)) return 0;
  return Math.min(duration, Math.max(0, Math.round(tick)));
}
