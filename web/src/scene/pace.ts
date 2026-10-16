import { type SkeinState, runEnded } from '../state/store';
import { alphaAt } from '../transport/frame';
import { PULSE_MS } from '../ui/rates';

/*
 * When the canvas draws (Task 8b, CD1): at once for a change the store makes to what it shows (`drawnChange`), and frame
 * after frame while anything moves (`keepRendering`). The render pacer applies both (`RenderPacer`).
 */

/** What decides whether the canvas keeps drawing: the store's playback, its seek, its two newest frames and a jump's pulse. */
export type PaceState = Pick<SkeinState, 'playing' | 'seekTo' | 'prevAt' | 'currAt' | 'curr' | 'session' | 'named'>;

/** Whether a jump's pulse (`named`) still runs at `now`, the display frame's time (`frameCache.at`): `PULSE_MS` from its start. */
export function pulsing(named: SkeinState['named'], now: number): boolean {
  return named !== null && now - named.at < PULSE_MS;
}

/**
 * Where a jump's pulse stands at `now`, on the clock `pulsing` reads: 0 at its start, 1 once it ends or with no drone
 * named, when no ring is drawn (`writeSymbols`); and 1 throughout under reduced motion (`reduced`, design §4.12), where the
 * named drones' labels alone show.
 */
export function pulsePhase(named: SkeinState['named'], now: number, reduced: boolean): number {
  if (named === null || reduced) return 1;
  const t = (now - named.at) / PULSE_MS;
  return t >= 1 ? 1 : Math.max(0, t);
}

/**
 * Whether the canvas draws another frame after one drawn for the time `now` (`performance.now()`, the display frame's):
 * while the run plays (short of its end, where it moves nothing), while a seek settles (its previews arrive, and its
 * status is chrome the labels keep clear of), while the camera moves (`moving`: a switch between the modes or a fly), until
 * the newest frame shows whole (`alphaAt` reaches 1), and while a jump's pulse runs (`pulsing`), unless motion is reduced
 * (`motion` false: the pulse then draws nothing, design §4.12). So interpolation runs through the last span after a pause,
 * where the §8.2 probe reads engine state to screen, and the frame after a pulse ends draws it gone.
 */
export function keepRendering(s: PaceState, moving: boolean, now: number, motion = true): boolean {
  return (s.playing && !runEnded(s)) || s.seekTo !== null || moving || alphaAt(now, s.prevAt, s.currAt) < 1 || (motion && pulsing(s.named, now));
}

/**
 * The store's values the canvas and its labels never draw: the panels', the timeline's and the readout's, the pollers'
 * triggers, and what goes with a frame that is drawn anyway (`seeks`, `landed`). A change to one of these alone asks for
 * no frame. Every other value is drawn, a new one included, until it is classed here (`pace.test.ts` classes each).
 */
export const QUIET_KEYS: ReadonlySet<keyof SkeinState> = new Set<keyof SkeinState>([
  'transport',
  'error',
  'rate',
  'horizon',
  'jumpNote',
  'jumpSeq',
  'pendingSeq',
  'keysOpen',
  'nisSamples',
  'nisTick',
  'coordFormat',
  'seeks',
  'landed',
  'seekSince',
  // The operator's selections counted (M1.5b Task 3): read by the off-screen chevron alone, and `select` changes the
  // selection, which is drawn, with it.
  'selectSeq',
  // The list slot's panel and its search (M1.5b Task 4; H3): read by the list, the tool rail, the frame's layout and
  // `keys.ts`. A panel that opens or closes moves the visible stage, which asks its own frame (`publishStage`).
  'listPanel',
  'listQuery',
  // Whether a card's WHY shows its math (M1.5b Task 6; H3, R14): the card draws it, the canvas and the labels do not.
  'factorsOpen',
  // Where a closed card hands the keyboard's focus back (M1.5b Task 7; H3, R10): read by the panel alone. `closeCard`
  // changes the selection, which is drawn, with it; a row the focus lands on rings its entity through `hover`, drawn.
  'returnTo',
  // The session's UTC start (M1.5c Task 5; C11), and whether the URL's epoch was refused (review m-1): the strip's DTG and
  // its tooltip read them; the canvas never. `setSession` sets both with the session, which is drawn.
  'epochMs',
  'epochIgnored',
  // The alert queue's frame, the latest that was no preview (M1.5c Task 6; notes §3.2): it changes with `curr`, which is
  // drawn; the queue and M2a's comms rows read it, the canvas never.
  'landedFrame',
  // The entry the Alerts panel brings into view and focuses (M1.5c Task 7; C7, C16), and whether it takes the focus (Task 10
  // fix round, I-2): the panel alone reads them, and clears them. `focusAlert` may close a card below 1500 px, which changes
  // the selection, drawn, with it.
  'alertFocus',
  'alertFocusTakes',
  // The order card the Orders panel brings into view and marks (M1.5c Task 10 fix round, m-4): the panel alone reads it.
  'orderReveal',
  // A new Attention entry's polite note and its count (M1.5c Task 7 review m-9): the toast's live region alone reads them,
  // and it is visually hidden; the canvas never.
  'attentionNote',
  'attentionNoteSeq',
  // Every input sent and what became of it (M1.5c Task 9; C12): the Orders panel and the rail's badge read it; the map draws
  // pending geometry from `pending`, which `sendInput` changes with it.
  'orders',
  // The drape's load (M1.5d Task 3; E5): the Layers panel's Basemap row reads it for its words; the terrain draws from
  // `basemap` and `imagery`, which the load changes with it when the drape lands or fails.
  'imageryState',
  // Each basemap's last contours choice (M1.5d Task 3; E6): read by the store alone, which changes `layers`, drawn, with it.
  'contourMemory',
]);

/**
 * Whether a drone query's answer `a` shows what `b` shows: the same object, or both for the same drone and tick. The
 * paused 2 Hz pollers answer again and again for the tick shown, and the engine is deterministic: a paused tick's state
 * never changes (an input applies to a later tick, and a seek drops the answer first).
 */
export function sameAnswer(a: { id: number; tick: number } | null | undefined, b: { id: number; tick: number } | null | undefined): boolean {
  return a === b || (a != null && b != null && a.id === b.id && a.tick === b.tick);
}

/**
 * Whether the store's change from `prev` to `next` changes what the canvas or its labels show, so it draws a frame. A
 * swapped action (a test holding the notices, the probe timing the store) changes nothing drawn, nor does a drone query
 * answered again for the same drone and tick (`sameAnswer`), as the selection's, the station card's and View as's pollers
 * answer twice a second while paused. Allocates nothing.
 */
export function drawnChange(next: SkeinState, prev: SkeinState): boolean {
  for (const k in next) {
    const key = k as keyof SkeinState;
    const value = next[key];
    if (value === prev[key] || typeof value === 'function' || QUIET_KEYS.has(key)) continue;
    if (key === 'droneInfo' && sameAnswer(next.droneInfo, prev.droneInfo)) continue;
    // The station card's answer (M2a Task 9), drawn: a silent drone's footprint reads it.
    if (key === 'stationInfo' && sameAnswer(next.stationInfo, prev.stationInfo)) continue;
    if (key === 'viewResult' && sameAnswer(next.viewResult?.view, prev.viewResult?.view)) continue;
    return true;
  }
  return false;
}
