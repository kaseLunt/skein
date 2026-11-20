import { describe, expect, test } from 'vitest';
import { TITLES, railButtonOf } from './ListPanel';
import { cardList, headingTakesFocus, panelCaption, rescuesFocus } from './Panel';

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

  test('the heading takes the focus for the operator at the laptop, and from a card a rename keyed anew at either size; never from elsewhere (review I-2, n-1)', () => {
    const at = (slot: 'right' | 'slot', o: Partial<{ wasSlot: 'right' | 'slot' | null; selected: boolean; fell: boolean; inCard: boolean }> = {}) =>
      headingTakesFocus({ slot, wasSlot: slot, selected: false, fell: false, inCard: false, ...o });
    // The laptop: the operator's selection; the window narrowed with the focus fallen from a row the card replaced.
    expect([at('slot', { selected: true }), at('slot', { wasSlot: 'right', fell: true }), at('slot', { wasSlot: null, fell: true })]).toEqual([true, true, true]);
    // A rename at either size: the focus that was in the card and fell with it comes back to the new heading (n-1).
    expect([at('slot', { fell: true, inCard: true }), at('right', { fell: true, inCard: true })]).toEqual([true, true]);
    // Never a focus the operator put elsewhere, nor one on the page from a press on the map, nor a desktop selection.
    expect([at('slot', { inCard: true }), at('right', { fell: true }), at('slot', { fell: true }), at('right', { selected: true }), at('right', { wasSlot: 'slot', fell: true })]).toEqual([false, false, false, false, false]);
  });

  test('the heading takes back a focus fallen from a control that went away while the card stayed, at either size; never one a press moved, one the control still holds, or one the closed card lost (final review I-1)', () => {
    const at = (slot: 'right' | 'slot' | null, o: Partial<{ fell: boolean; gone: boolean; pressed: boolean }> = {}) => rescuesFocus({ slot, fell: true, gone: true, pressed: false, ...o });
    // The drone card asking again after a seek, a track card whose track left the picture, a control turned disabled.
    expect([at('right'), at('slot')]).toEqual([true, true]);
    // The focus went elsewhere (the timeline, a row), the control still stands (a press on the map left it), a press moved
    // the focus, or the card closed (Esc, back: `handBack` hands it on).
    expect([at('right', { fell: false }), at('slot', { gone: false }), at('right', { pressed: true }), at(null)]).toEqual([false, false, false, false]);
  });

  test("a slot card steps through its own entity's list: a drone's the Drones list, a track's the Tracks list (review m-5)", () => {
    expect([cardList('drone'), cardList('track')]).toEqual(['drones', 'tracks']);
  });

  test('every slot panel has a title, and its rail button is found by data-panel, never by its label (the Alerts button reads "Alerts: 2 unacknowledged")', () => {
    expect(Object.keys(TITLES).sort()).toEqual(['alerts', 'areas', 'drones', 'exercise', 'layers', 'orders', 'tracks']);
    expect(railButtonOf('alerts')).toBe('.tool-rail button[data-panel="alerts"]');
  });
});
