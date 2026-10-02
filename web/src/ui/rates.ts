/*
 * How often what changes on screen is read (spec §9 rule 7: changing values update at a limited
 * rate, so they do not jitter). The one place these rates are written; free of React, so the
 * browser tests import them rather than restate them.
 */

/**
 * How often changing figures refresh, Hz: spec §9 rule 7 allows at most 2 Hz in labels and 4 Hz in
 * the HUD, and every figure but the mission clock (4 Hz) keeps to 2 Hz: the labels' text, the HUD's
 * counts and message rate, the panels' figures, the drone queries behind them and the timeline's
 * simulated band.
 */
export const FIGURE_HZ = 2;
/** The same cadence as an interval, ms. */
export const FIGURE_MS = 1000 / FIGURE_HZ;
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
