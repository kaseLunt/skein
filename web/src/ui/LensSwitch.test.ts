import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { newHealthyEnds } from '../scene/radioLinks';
import { COVERAGE_FADE_S, COVERAGE_FRESH_S } from '../scene/terrainMaterial';
import { commsTag, commsWordsOf, commsWordsShown, coverageLegend, lensTag } from './LensSwitch';

describe('the lens chrome says what the stage shows', () => {
  test('the lens tag names the lens, and the viewed drone', () => {
    expect([lensTag('picture', null), lensTag('truth', null), lensTag('view', 37)]).toEqual([
      'OPERATOR PICTURE',
      'TRUTH · EVALUATOR',
      'VIEW AS D37 · LOCAL KNOWLEDGE',
    ]);
  });

  test("View as explains its shading: the cells the drone knows were observed, by how recently (cold visitor #5)", () => {
    // The wash's own constants (`coverageFreshness`): full under COVERAGE_FRESH_S, none from COVERAGE_FADE_S; a track's age
    // threshold (`FRESH_S`, 10 s) is another rule (C3).
    expect([COVERAGE_FRESH_S, COVERAGE_FADE_S]).toEqual([5, 120]);
    expect(coverageLegend(37)).toBe('Lighter ground: cells D37 knows were observed, lightest within 5 s, fading out by 2 min');
  });

  test('the lens bar says what the Comms layer shows: in Truth, how many links it does not draw, the weak ones drawn only at the selection and the ones cut by script, a zero term left out; station-known links in Picture, no links under View as (M2b; U7)', () => {
    expect([commsTag('truth', true, 533, 316), commsTag('truth', true, 533, 0), commsTag('truth', true, 0, 316), commsTag('truth', true, 0, 0)]).toEqual([
      'COMMS · 316 weak · 533 cut by script',
      'COMMS · 533 cut by script',
      'COMMS · 316 weak',
      'COMMS',
    ]);
    // Picture's and View as's words are unchanged, whatever the counts; off, none.
    expect([commsTag('picture', true, 540, 316), commsTag('view', true, 0, 0), commsTag('truth', false, 540, 316)]).toEqual([
      'COMMS · station-known links',
      'COMMS · not drawn under View as',
      '',
    ]);
  });

  test("the lens bar's words from a frame's rows, end to end: the weak links drawn only at the selection and the links cut by script, each counted in its own term (Task 12b review m-1)", () => {
    // Nodes 0–3 each with a healthy two-way link; two weak two-way links between them, both ends healthy, so drawn only at
    // the selection; three cut rows (one weak, as a long-range cut arrives); and a weak link drone 4 hangs by, drawn, so not
    // counted. Two weak and three cut: a reading that swapped the counts would say so.
    const rows = new Float32Array([
      0, 1, 30, 30, 3, 1, 2, 30, 30, 3, 2, 3, 30, 30, 3, 0, 3, 30, 30, 3,
      0, 2, 16, 15, 7, 1, 3, 16, 15, 7,
      1, 4, 30, 30, 11, 2, 4, 30, 30, 9, 3, 4, 16, 15, 15,
      4, 5, 16, 15, 7,
    ]);
    const healthy = newHealthyEnds();
    expect([commsWordsOf('truth', rows, healthy), commsWordsOf('picture', rows, healthy), commsWordsOf('truth', new Float32Array(0), healthy)]).toEqual([
      'COMMS · 2 weak · 3 cut by script',
      'COMMS · station-known links',
      'COMMS',
    ]);
    // The lens bar reads its words through it, once a figure period, and again at once for a new lens.
    const chrome = readFileSync(new URL('./StageChrome.tsx', import.meta.url), 'utf8');
    expect(chrome).toMatch(/useSampled\(\(\) => commsWordsOf\(lens, useStore\.getState\(\)\.curr\?\.radioLinks \?\? NO_LINKS, healthy\), FIGURE_HZ, Object\.is, lens\)/);
  });

  test("the Comms words show whenever the layer is on, in every lens: Picture names received reports and View as explains the layer is hidden; the lens bar mounts them by that rule alone (M2a Task 11 review M-5)", () => {
    const lenses = ['picture', 'truth', 'view'] as const;
    expect(lenses.map((lens) => commsWordsShown(lens, true))).toEqual([true, true, true]);
    expect(lenses.map((lens) => commsWordsShown(lens, false))).toEqual([false, false, false]);
    // The lens bar's one mount of the words, by the rule (comments aside).
    const chrome = readFileSync(new URL('./StageChrome.tsx', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(chrome.match(/<CommsCount\b[^>]*\/>/g)).toEqual(['<CommsCount lens={lens} />']);
    expect(chrome).toContain('{commsWordsShown(lens, comms) && <CommsCount lens={lens} />}');
    // Mounted after the lens tag and before the untracked count, so the count's reserved box ends the bar with the Comms
    // words on, as it does with them off, and nothing after it shifts (design batch Q15).
    const [tag, words, untracked] = ['data-testid="lens-tag"', '<CommsCount lens={lens} />', 'className="untracked-count"'].map((s) => chrome.indexOf(s));
    expect([tag >= 0, tag < words, words < untracked]).toEqual([true, true, true]);
  });
});
