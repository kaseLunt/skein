import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { COVERAGE_FADE_S, COVERAGE_FRESH_S } from '../scene/terrainMaterial';
import { commsTag, commsWordsShown, coverageLegend, lensTag } from './LensSwitch';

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

  test('the lens bar says what the Comms layer shows: the cut count in Truth, true links Truth-only elsewhere (U7)', () => {
    expect([commsTag('truth', true, 540), commsTag('truth', true, 0), commsTag('picture', true, 540), commsTag('view', true, 0), commsTag('truth', false, 540)]).toEqual([
      'COMMS · 540 links cut by script',
      'COMMS',
      'COMMS · true links in Truth only',
      'COMMS · true links in Truth only',
      '',
    ]);
  });

  test("the Comms words show whenever the layer is on, in every lens: in Picture and View as they are the only cue it is on; the lens bar mounts them by that rule alone (M2a Task 11 review M-5)", () => {
    const lenses = ['picture', 'truth', 'view'] as const;
    expect(lenses.map((lens) => commsWordsShown(lens, true))).toEqual([true, true, true]);
    expect(lenses.map((lens) => commsWordsShown(lens, false))).toEqual([false, false, false]);
    // The lens bar's one mount of the words, by the rule (comments aside).
    const chrome = readFileSync(new URL('./StageChrome.tsx', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(chrome.match(/<CommsCount\b[^>]*\/>/g)).toEqual(['<CommsCount lens={lens} />']);
    expect(chrome).toContain('{commsWordsShown(lens, comms) && <CommsCount lens={lens} />}');
  });
});
