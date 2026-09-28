/** A press that strays farther than this from where it went down, at any moment, is a drag (a pan or a turn), not a click, px. */
export const CLICK_SLOP_PX = 4;

/**
 * Tells a click from a drag by the farthest the pointer travelled from where it went down, so a
 * pan that returns to its start is still a drag. Feed it the press, every move and the release,
 * in stage pixels. Allocates nothing.
 */
export class ClickTracker {
  private active = false;
  private x0 = 0;
  private y0 = 0;
  private travel = 0;

  /** A press at (x, y); only an `eligible` one (the left button, on the map) can become a click. */
  down(x: number, y: number, eligible: boolean): void {
    this.active = eligible;
    this.x0 = x;
    this.y0 = y;
    this.travel = 0;
  }

  move(x: number, y: number): void {
    if (this.active) this.travel = Math.max(this.travel, Math.hypot(x - this.x0, y - this.y0));
  }

  /** The release at (x, y): whether the press was a click. Ends the press. */
  up(x: number, y: number): boolean {
    this.move(x, y);
    const click = this.active && this.travel <= CLICK_SLOP_PX;
    this.active = false;
    return click;
  }

  /** The browser took the pointer away: the press is not a click. */
  cancel(): void {
    this.active = false;
  }
}
