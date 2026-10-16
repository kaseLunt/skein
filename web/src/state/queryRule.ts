import type { Frame } from '../transport/frame';
import type { DroneInfo, DroneViewResult, StationDroneInfo } from '../transport/types';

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
 * Whether playback stands still at frame `curr`: paused, or at the run's last tick, where no frame comes though the rate is
 * kept (the store's `runEnded`). A drone query then answers for the tick shown, once the frame it owes has landed.
 */
export function standsStill(s: { playing: boolean; curr: Frame | null; session: { durationTicks: number } | null }): boolean {
  return !s.playing || (s.curr !== null && s.session !== null && s.curr.tick >= s.session.durationTicks);
}

/**
 * The selected drone's query as a card draws its figures with frame `curr` (Task 12d B4): by the one rule (`usableInfo`),
 * and while playback stands still (`still`) only the answer for the tick shown. So a paused card never shows a figure from
 * an earlier tick, the answer drawn as it paused, and then changes it when the paused tick's answer lands: until then it
 * asks, as on a first selection.
 */
export function cardInfo(info: DroneInfo | null, curr: Frame | null, still: boolean): DroneInfo | null {
  const usable = usableInfo(info, curr);
  return usable !== null && still && usable.tick !== curr?.tick ? null : usable;
}

/**
 * What a card's answers key reads: the lens, the drone it views, the two drone queries and the frame they are drawn with,
 * the seeks landed (`seeks`, counted on the frame a start or seek lands on, never on a preview), and whether playback
 * stands still (`standsStill`) and at which landed tick.
 */
export interface AnswersState {
  lens: string;
  viewDrone: number | null;
  droneInfo: DroneInfo | null;
  viewResult: DroneViewResult | null;
  curr: Frame | null;
  seeks: number;
  playing: boolean;
  landed: number | null;
  session: { durationTicks: number } | null;
}

/**
 * Which answers a card shows (D4): the lens and the drone it views; the drone whose query answer may be drawn with `curr`
 * (`usableInfo`), only `drone`'s when one is named, else −1; whether the View-as answer may be (`answersFor`); and the
 * seeks landed. A card reads its words and figures, the answers' among them, at `FIGURE_HZ`, while the queries land at
 * `QUERY_HZ`, and reads them again at once when this changes: the first answer for a selection ("asking…" ends as it
 * lands, paused too), an answer about another drone (a track's custodian handed over), the answers a seek drops, a lens
 * switch, and every landing, so a card that held no answer (an unheld track's) shows the landed tick at once too, as the
 * strip, the Alerts panel and the lists do. A seek's previews count no landing, so a dragged timeline still reads at 1 Hz.
 * While playback stands still it also changes on the pause, on a frame landing after it and when an answer for the tick
 * shown lands (Task 12d B4), so a paused card reads the paused tick at once and nothing after.
 */
export function answersKey(s: AnswersState, drone: number | null = null): string {
  const info = usableInfo(s.droneInfo, s.curr);
  const id = info !== null && (drone === null || info.id === drone) ? info.id : -1;
  const view = s.viewResult !== null && answersFor(s.viewResult.view.tick, s.curr) ? 1 : 0;
  // Standing still: the tick landed, and whether each answer is for it. The pause, a frame landing after it, and the
  // answer for the tick shown each read the card again at once, so its figures settle at once and then hold still (Task
  // 12d B4). Never a preview, which lands nothing. Playing, none of these: a later answer waits for the next read.
  const still = standsStill(s) ? `:${s.landed}:${info?.tick === s.landed ? 1 : 0}:${s.viewResult?.view.tick === s.landed ? 1 : 0}` : '';
  return `${s.lens}:${s.viewDrone}:${id}:${view}:${s.seeks}${still}`;
}

/**
 * Which station answer the station card shows (D4, as `answersKey` is the drone card's): the lens, whether the station's
 * answer about `drone` may be drawn with `curr` (`answersFor`), the seeks landed, and, while playback stands still
 * (`standsStill`), the landed tick and whether the answer is for it. A change reads the card's words again at once, so
 * `asking the station…` ends as the first answer lands and a landed seek shows at once; playing, a later answer about the
 * same drone waits for the card's next read.
 */
export function stationAnswersKey(
  s: Pick<AnswersState, 'lens' | 'curr' | 'seeks' | 'playing' | 'landed' | 'session'> & { stationInfo: StationDroneInfo | null },
  drone: number,
): string {
  const info = s.stationInfo !== null && s.stationInfo.id === drone && answersFor(s.stationInfo.tick, s.curr) ? s.stationInfo : null;
  const still = standsStill(s) ? `:${s.landed}:${info?.tick === s.landed ? 1 : 0}` : '';
  return `${s.lens}:${info === null ? -1 : drone}:${s.seeks}${still}`;
}
