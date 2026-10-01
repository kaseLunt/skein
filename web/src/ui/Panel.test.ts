import { describe, expect, test } from 'vitest';
import { panelCaption } from './Panel';

describe("the panel's caption", () => {
  test('says whose knowledge the card shows, by lens: the drone its own record under View as alone, the operator picture else (M6; Task 6 review m-4)', () => {
    // Under View as the drone card is the drone's own record: its own identities, its own copy of the intent, no report age.
    expect(panelCaption({ kind: 'drone', id: 12 }, 'view')).toBe("D12's own record");
    // In Picture and Truth its facts are the station's: the report's age from its fleet picture, the task from its links,
    // the tracks by its numbers. Truth adds ghosts to the stage, and nothing of the evaluator's to the card.
    expect(panelCaption({ kind: 'drone', id: 12 }, 'picture')).toBe('Operator picture');
    expect(panelCaption({ kind: 'drone', id: 12 }, 'truth')).toBe('Operator picture');
    // The track card is the station's in every lens (the View-as track card is Task 7's to decide).
    expect(panelCaption({ kind: 'track', origin: 4, seq: 7 }, 'picture')).toBe('Operator picture');
    expect(panelCaption({ kind: 'track', origin: 4, seq: 7 }, 'truth')).toBe('Operator picture');
    expect(panelCaption({ kind: 'track', origin: 4, seq: 7 }, 'view')).toBe('Operator picture');
    // With nothing selected, no caption.
    expect(panelCaption(null, 'truth')).toBeNull();
  });
});
