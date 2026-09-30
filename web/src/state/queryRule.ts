import type { Frame } from '../transport/frame';
import type { DroneInfo } from '../transport/types';

/**
 * The one rule for drawing a drone query with an engine frame, the View-as `view` query and the
 * selected drone's `drone` query alike: an answer is drawn only with a frame at or after the tick it
 * answers for, never with an earlier one (an answer asked before a seek back), and nothing is drawn
 * before a first frame. A seek frame, a seek's preview too, also drops the answers held
 * (`receiveFrame`), and the frame it lands on counts the seek (`seeks`), which both pollers watch to
 * ask again at once, so a seek forward never draws the old tick's answer either.
 */
export function answersFor(tick: number, curr: Frame | null): boolean {
  return curr !== null && tick <= curr.tick;
}

/** The selected drone's query if it may be drawn with frame `curr` (`answersFor`), else null. */
export function usableInfo(info: DroneInfo | null, curr: Frame | null): DroneInfo | null {
  return info !== null && answersFor(info.tick, curr) ? info : null;
}
