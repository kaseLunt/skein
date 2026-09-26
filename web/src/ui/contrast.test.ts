import { describe, expect, test } from 'vitest';
import { contrast, luminance, over, parseHex, toHex } from './contrast';

describe('contrast (WCAG 2.x)', () => {
  test('white on black is 21:1 and a colour on itself is 1:1', () => {
    expect(contrast(parseHex('#ffffff'), parseHex('#000000'))).toBeCloseTo(21, 9);
    expect(contrast(parseHex('#000000'), parseHex('#ffffff'))).toBeCloseTo(21, 9);
    expect(contrast(parseHex('#4da3ff'), parseHex('#4da3ff'))).toBe(1);
  });

  test('matches the published figure for the lightest grey that passes AA on white', () => {
    // #767676 on white is 4.54:1 (WebAIM contrast checker); #777777 falls just short at 4.48:1.
    expect(contrast(parseHex('#767676'), parseHex('#ffffff'))).toBeCloseTo(4.54, 2);
    expect(contrast(parseHex('#777777'), parseHex('#ffffff'))).toBeCloseTo(4.48, 2);
  });

  test('relative luminance is 0 for black and 1 for white', () => {
    expect(luminance(parseHex('#000000'))).toBe(0);
    expect(luminance(parseHex('#ffffff'))).toBeCloseTo(1, 12);
  });

  test('toHex inverts parseHex and rounds composites to 8 bits', () => {
    expect(toHex(parseHex('#a8c4e0'))).toBe('#a8c4e0');
    expect(toHex(over(parseHex('#ffffff'), 0.5, parseHex('#000000')))).toBe('#808080');
  });
});
