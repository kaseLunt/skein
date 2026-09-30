import { describe, expect, test } from 'vitest';
import { NIS_95, nisBoundText, nisTitle } from './nis';
import { sparkBand, sparkPoints } from './Sparkline';

describe("the NIS readout's reference: the 95 % chi-square bound for 2 degrees of freedom (cold visitor #12)", () => {
  test('is 5.99, the 95 % quantile of chi-square with 2 degrees of freedom', () => {
    // Chi-square with 2 degrees of freedom is exponential with mean 2: P(NIS <= q) = 1 − exp(−q / 2).
    expect(1 - Math.exp(-NIS_95 / 2)).toBeCloseTo(0.95, 12);
    expect(NIS_95.toFixed(2)).toBe('5.99');
  });

  test('the words say what the bound means, and whether the value is past it', () => {
    expect(nisBoundText()).toBe('Shaded: below 5.99, where 95 % of values fall while the filter is consistent (χ², 2 degrees of freedom)');
    expect(nisTitle(0.5)).toBe(
      'Normalised innovation squared of the latest measurement: 0.5, within the 95 % bound of 5.99 (χ², 2 degrees of freedom). Above it, the track moved more than its filter expected',
    );
    expect(nisTitle(7.5)).toMatch(/^Normalised innovation squared of the latest measurement: 7\.5, above the 95 % bound of 5\.99 /);
    expect(nisTitle(null)).toMatch(/^Normalised innovation squared of the latest measurement: none yet; /);
  });

  test('the sparkline scales to the bound at least, so the band always shows, and draws it from 0 to the bound', () => {
    // 20 px high, inset by the line's width: values 0 and the bound map to the band's bottom and top.
    const low = sparkPoints([0, 1], NIS_95);
    const band = sparkBand([0, 1], NIS_95);
    const ys = low.split(' ').map((p) => Number(p.split(',')[1]));
    expect(ys[0]).toBeCloseTo(band.y + band.height, 1);
    expect(band.y).toBeGreaterThan(0);
    // A value past the bound rescales: the band's top comes down in proportion.
    const high = sparkBand([0, 2 * NIS_95], NIS_95);
    expect(high.height).toBeCloseTo(band.height / 2, 1);
  });
});
