export function formatClock(tick: number, hz: number): string {
  const s = Math.floor(tick / hz);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
