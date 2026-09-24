/** Converts wall time into simulation ticks at a chosen rate without catch-up spirals. */
export class Pacer {
  private rate = 0;
  private base: number;
  private done = 0;

  constructor(now: number) {
    this.base = now;
  }

  setRate(ticksPerSecond: number, now: number): void {
    this.rate = Math.max(0, ticksPerSecond);
    this.rebase(now);
  }

  rebase(now: number): void {
    this.base = now;
    this.done = 0;
  }

  /** Ticks to step now, at most `maxPerCall`. When capped, the schedule rebases so the simulation lags. */
  due(now: number, maxPerCall: number): number {
    if (this.rate <= 0) return 0;
    const n = Math.floor(((now - this.base) * this.rate) / 1000) - this.done;
    if (n > maxPerCall) {
      this.rebase(now);
      return maxPerCall;
    }
    if (n <= 0) return 0;
    this.done += n;
    return n;
  }
}
