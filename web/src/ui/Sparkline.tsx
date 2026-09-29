import { LINE_PX } from '../scene/lineWidths';

const W = 120;
const H = 20;

/** The trace's top value: the values' own range from 0, at least 0 to 1, and at least up to `band`. */
function top(values: number[], band: number): number {
  return Math.max(1, band, ...values);
}

/** The height in the box of value `v` under a top value of `hi`, inset by the line's width. */
function yOf(v: number, hi: number): number {
  const inset = LINE_PX.sparkline;
  return H - inset - (v / hi) * (H - 2 * inset);
}

/** The polyline points of `values` in a `W × H` box, scaled from 0 to their top (`top`). */
export function sparkPoints(values: number[], band = 0): string {
  const hi = top(values, band);
  return values.map((v, i) => `${((i / (values.length - 1)) * W).toFixed(1)},${yOf(v, hi).toFixed(1)}`).join(' ');
}

/** The reference band under the trace, from 0 up to `band`, on the trace's scale. */
export function sparkBand(values: number[], band: number): { y: number; height: number } {
  const hi = top(values, band);
  const y = yOf(band, hi);
  return { y, height: yOf(0, hi) - y };
}

/**
 * A 120 × 20 px trace of recent values, oldest at the left, over a shaded reference band from 0 to
 * `band` when one is given (the NIS's 95 % bound, `nis.ts`): the scale reaches the band at least,
 * so it always shows.
 */
export function Sparkline({ values, label, band }: { values: number[]; label: string; band?: number }) {
  const b = band === undefined ? null : sparkBand(values, band);
  return (
    <svg className="sparkline" width={W} height={H} aria-label={label}>
      {b && <rect className="spark-band" x={0} y={b.y} width={W} height={b.height} />}
      {values.length >= 2 && <polyline points={sparkPoints(values, band)} fill="none" strokeWidth={LINE_PX.sparkline} strokeLinejoin="round" />}
    </svg>
  );
}
