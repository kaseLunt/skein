/** A length of mission time, `mm:ss`: how long something lasts, such as the run. */
export function formatSpan(ticks: number, hz: number): string {
  const s = Math.floor(ticks / hz);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * A moment of the run as mission-elapsed time, `T+05:10` (TR2): every moment the view names, the clocks (set in Plex
 * Mono), the jump notice, the chip, the settle status, the strip's tip and the histories (in Sans) alike. The mission's
 * own clock, primary everywhere; the strip adds the Zulu date-time group from the session's real start beside it (`dtg`,
 * ruling 5).
 */
export function formatClock(tick: number, hz: number): string {
  return `T+${formatSpan(tick, hz)}`;
}
