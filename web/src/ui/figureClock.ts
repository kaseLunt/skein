import { FIGURE_MS } from './rates';

/**
 * The label layer's figure clock, for the browser tests alone (`window.__skeinFigureClock`), never set in the app. Its period,
 * `ms`, is `FIGURE_MS` (D4, main §9 rule 7) unless a test changes it; `ticks` counts the ticks it has struck. It times the
 * labels' text refresh (`collectLabels`), the frame the layer owes itself for it (`labelFrameDue`), the furniture read that
 * rides it (`readsFurniture`) and the area figures' quiet period after a reading (`stepAreaFigures`).
 *
 * The rule a test proves with it is relative: figures change no faster than the clock, whatever its period. A runner that
 * draws in software lands a seek in more than a second (PR #10's CI: 1.45 s), so a test lengthens the clock to keep a drag's
 * landings faster than it; and one holds it (`Infinity`: no time-based refresh at all) so that only a landing can rename a
 * track. Hold with `Infinity`, never a large finite period: the owed frame's timer (`setTimeout`) fires at once past about
 * 24.8 days.
 */
export const figureClock = { ms: FIGURE_MS, ticks: 0 };
