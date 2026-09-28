import { LINE_PX } from '../scene/lineWidths';

const W = 120;
const H = 20;

/** The polyline points of `values` in a `W × H` box, scaled to their own range from 0 (at least 0 to 1). */
export function sparkPoints(values: number[]): string {
  const hi = Math.max(1, ...values);
  const inset = LINE_PX.sparkline;
  return values.map((v, i) => `${((i / (values.length - 1)) * W).toFixed(1)},${(H - inset - (v / hi) * (H - 2 * inset)).toFixed(1)}`).join(' ');
}

/** A 120 × 20 px trace of recent values, oldest at the left. */
export function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return <svg className="sparkline" width={W} height={H} aria-label={label} />;
  return (
    <svg className="sparkline" width={W} height={H} aria-label={label}>
      <polyline points={sparkPoints(values)} fill="none" strokeWidth={LINE_PX.sparkline} strokeLinejoin="round" />
    </svg>
  );
}
