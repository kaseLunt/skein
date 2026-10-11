/*
 * How often what changes on screen is read (spec §9 rule 7: changing values update at a limited
 * rate, so they do not jitter). The one place these rates are written; free of React, so the
 * browser tests import them rather than restate them.
 */

/**
 * How often a text figure refreshes, Hz: once a second, the human-factors limit for alphanumerics read reliably
 * (MIL-HDBK-761A, through the FAA's HFDS §8.5.1.3) and spec §9 rule 7's limited rate (D4). The labels' figures, the strip's
 * counts and message rate, the cards' figures, the Alerts and Orders readings, the Truth count.
 */
export const FIGURE_HZ = 1;
/** The same cadence as an interval, ms. */
export const FIGURE_MS = 1000 / FIGURE_HZ;
/**
 * How often the view asks the worker and reads the stage's furniture, Hz (D4): the drone and View-as queries (the footprint,
 * the View-as coverage wash, the NIS trace), the label layer's and the off-screen chevron's furniture reads (labels clear a
 * notice within half a second), and the timeline's simulated band. Geometry and clearance, not words.
 */
export const QUERY_HZ = 2;
/** The same cadence as an interval, ms. */
export const QUERY_MS = 1000 / QUERY_HZ;
/**
 * How often a list's rows are read, Hz: a list re-sorts at most once a second (design §4.8). Its own constant beside
 * `FIGURE_HZ`, which it equals: a list keeps its pace whatever the figures do.
 */
export const LIST_HZ = 1;
/**
 * The mission clock updates four times a second, the HUD's limit (spec §9 rule 7): the one clock the
 * HUD, the timeline and a seek's status show (`clock`), and the timeline's event buttons.
 */
export const CLOCK_HZ = 4;
/**
 * A pulse's length, ms (spec §9 rule 8: the only animation besides real movement is a brief pulse on a state change or an
 * alert; design §4.12): the custody figure's when it falls (`Hud`, its CSS `--pulse`), and the ring of each drone a jump
 * names (`Symbols`, `pace.ts`'s `pulsing`). Here, free of React, so the scene's pacing and the browser tests import it.
 */
export const PULSE_MS = 600;
