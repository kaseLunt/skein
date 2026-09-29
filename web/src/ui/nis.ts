/*
 * The NIS readout's reference (cold visitor #12). A drone's filter measures a track's position in
 * two dimensions (`kf::update`), so while the filter's uncertainty is right, the normalised
 * innovation squared (NIS) of each measurement follows chi-square with 2 degrees of freedom. That
 * distribution is exponential with mean 2: P(NIS ≤ q) = 1 − exp(−q / 2), so the value 95 % of
 * measurements stay below is q = −2 ln(1 − 0.95) = −2 ln 0.05 ≈ 5.99. One NIS above it now and then
 * is expected (1 in 20); many in a row mean the track moves more than its filter expects.
 */

/** The 95 % chi-square bound of a 2-D measurement's NIS: −2 ln 0.05 ≈ 5.99. */
export const NIS_95 = -2 * Math.log(1 - 0.95);

/** The bound as the panels print it. */
const BOUND = NIS_95.toFixed(2);

/** What the sparkline's shaded band shows, under the trace. */
export function nisBoundText(): string {
  return `Shaded: below ${BOUND}, where 95 % of values fall while the filter is consistent (χ², 2 degrees of freedom)`;
}

/** The NIS readout's tooltip: the value against the bound, and what a value past it means. */
export function nisTitle(nis: number | null): string {
  const value =
    nis === null ? 'none yet; ' : `${nis.toFixed(1)}, ${nis > NIS_95 ? 'above' : 'within'} `;
  return (
    `Normalised innovation squared of the latest measurement: ${value}` +
    `${nis === null ? 'its' : 'the'} 95 % bound ${nis === null ? 'is' : 'of'} ${BOUND} (χ², 2 degrees of freedom). ` +
    'Above it, the track moved more than its filter expected'
  );
}
