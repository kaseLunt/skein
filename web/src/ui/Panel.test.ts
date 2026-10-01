import { describe, expect, test } from 'vitest';
import { cardList, panelCaption } from './Panel';

describe("the panel's caption", () => {
  test('says whose knowledge the card shows, by lens: the drone its own record under View as alone, the operator picture else (M6; Task 6 review m-4)', () => {
    // Under View as the drone card is the drone's own record: its own identities, its own copy of the intent, no report age.
    expect(panelCaption({ kind: 'drone', id: 12 }, 'view', 12)).toBe("D12's own record");
    // In Picture and Truth its facts are the station's: the report's age from its fleet picture, the task from its links,
    // the tracks by its numbers. Truth adds ghosts to the stage, and nothing of the evaluator's to the card.
    expect(panelCaption({ kind: 'drone', id: 12 }, 'picture', null)).toBe('Operator picture');
    expect(panelCaption({ kind: 'drone', id: 12 }, 'truth', null)).toBe('Operator picture');
    expect(panelCaption({ kind: 'track', origin: 4, seq: 7 }, 'picture', null)).toBe('Operator picture');
    expect(panelCaption({ kind: 'track', origin: 4, seq: 7 }, 'truth', null)).toBe('Operator picture');
    // With nothing selected, no caption.
    expect(panelCaption(null, 'truth', null)).toBeNull();
  });

  test("under View as the track card is the viewed drone's own record of the track (design §5; Task 2 review m1)", () => {
    expect(panelCaption({ kind: 'track', origin: 4, seq: 7 }, 'view', 12)).toBe("D12's own record");
  });

  test("a slot card steps through its own entity's list: a drone's the Drones list, a track's the Tracks list (review m-5)", () => {
    expect([cardList('drone'), cardList('track')]).toEqual(['drones', 'tracks']);
  });
});
