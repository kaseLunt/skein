import type { Frame } from '../transport/frame';
import type { DroneInfo, DroneViewResult } from '../transport/types';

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

/**
 * What a card's answers key reads: the lens, the drone it views, the two drone queries and the frame they are drawn with,
 * and the seeks landed (`seeks`, counted on the frame a start or seek lands on, never on a preview).
 */
export interface AnswersState {
  lens: string;
  viewDrone: number | null;
  droneInfo: DroneInfo | null;
  viewResult: DroneViewResult | null;
  curr: Frame | null;
  seeks: number;
}

/**
 * Which answers a card shows (D4): the lens and the drone it views; the drone whose query answer may be drawn with `curr`
 * (`usableInfo`), only `drone`'s when one is named, else −1; whether the View-as answer may be (`answersFor`); and the
 * seeks landed. A card reads its words and figures, the answers' among them, at `FIGURE_HZ`, while the queries land at
 * `QUERY_HZ`, and reads them again at once when this changes: the first answer for a selection ("asking…" ends as it
 * lands, paused too), an answer about another drone (a track's custodian handed over), the answers a seek drops, a lens
 * switch, and every landing, so a card that held no answer (an unheld track's) shows the landed tick at once too, as the
 * strip, the Alerts panel and the lists do. A seek's previews count no landing, so a dragged timeline still reads at 1 Hz.
 */
export function answersKey(s: AnswersState, drone: number | null = null): string {
  const info = usableInfo(s.droneInfo, s.curr);
  const id = info !== null && (drone === null || info.id === drone) ? info.id : -1;
  const view = s.viewResult !== null && answersFor(s.viewResult.view.tick, s.curr) ? 1 : 0;
  return `${s.lens}:${s.viewDrone}:${id}:${view}:${s.seeks}`;
}
