import { describe, expect, test } from 'vitest';
import { NAME_PROBLEM, faceChars, nameProblem, outsideFace } from './glyphs';

describe('the characters each Plex face draws (design §4.2)', () => {
  test("Sans draws Latin-1 and the words' marks; Mono the identifiers, clocks and coordinates", () => {
    expect(outsideFace('Valley Watch — Valley of Fire, NV · 11/12 held · χ² ≥ 5.99 → D12’s', 'sans')).toEqual([]);
    expect(outsideFace('T+05:10 / 20:00 · 11S QA 2231 3450 · 612 m · 36.43012° N · —', 'mono')).toEqual([]);
    expect(outsideFace('▸ ● ✓', 'sans')).toEqual(['▸', '●', '✓']);
    expect(outsideFace('σ', 'mono')).toEqual(['σ']);
    expect([faceChars('sans').has(0xff), faceChars('mono').has(0xe9)]).toEqual([true, false]);
  });

  test('an area name the type cannot show is refused, with the reason (build notes §6)', () => {
    expect([nameProblem('Ridge watch 2'), nameProblem('Crête Nord')]).toEqual([null, null]);
    expect([nameProblem('Ridge ✓'), nameProblem('山')]).toEqual([NAME_PROBLEM, NAME_PROBLEM]);
  });
});
