import { describe, expect, test } from 'vitest';
import { RUN_ENDED, refusalText } from './refusal';

describe("an engine refusal in the operator's words: no ticks, no input or field names (cold visitor #10)", () => {
  test('an input after the run has ended', () => {
    expect(refusalText('the run ends at tick 12000; an input for tick 12001 would never be applied')).toBe(RUN_ENDED);
    expect(RUN_ENDED).toBe('the run has ended, so nothing more can be applied');
  });

  test("a track the operator picture no longer holds, by its own identity when no name is given: never the engine's T name", () => {
    expect(refusalText('invalid operator input: SetTrackPriority.track T999.999 is not in the operator picture; it may have been renamed or dropped')).toBe(
      'D999·#999 is not in the operator picture; it may have been renamed or dropped',
    );
  });

  test('a priority refusal names the track as the operator does (F38)', () => {
    expect(refusalText('SetTrackPriority.track T12.3 is not in the operator picture; it may have been renamed or dropped', 'T039')).toBe(
      'T039 is not in the operator picture; it may have been renamed or dropped',
    );
    expect(refusalText('invalid operator input: SetTrackPriority.track T12.3 is not in the operator picture; it may have been renamed or dropped', 'D12·#3')).toBe(
      'D12·#3 is not in the operator picture; it may have been renamed or dropped',
    );
  });

  test("a watch area the engine cannot take names the form's parts", () => {
    // As the WASM API gives it (`OperatorInput::validate`'s reason alone), and as `SimError` words it.
    expect(refusalText('AddWatchArea.polygon needs at least 3 vertices, found 2')).toBe('the outline needs at least 3 points, found 2');
    expect(refusalText('invalid operator input: AddWatchArea.polygon needs at least 3 vertices, found 2')).toBe('the outline needs at least 3 points, found 2');
    expect(refusalText('invalid operator input: AddWatchArea.polygon has a non-finite vertex')).toBe('the outline has a point that is not a number');
    expect(refusalText('invalid operator input: AddWatchArea.name must not be empty')).toBe('the name must not be empty');
    expect(refusalText('invalid operator input: AddWatchArea.priority must be in (0, 100], found 0')).toBe('the priority weight must be in (0, 100], found 0');
  });

  test('an input for a tick already past, and anything unknown, says no tick and keeps what it can', () => {
    expect(refusalText('input scheduled for tick 90, but the simulation is already at tick 100')).toBe('it came after the moment it was for had passed');
    expect(refusalText('no simulation is loaded')).toBe('no simulation is loaded');
  });

  test('no refusal it words mentions a tick or an input type', () => {
    const words = [
      'the run ends at tick 12000; an input for tick 12001 would never be applied',
      'invalid operator input: SetTrackPriority.track T1.2 is not in the operator picture; it may have been renamed or dropped',
      'invalid operator input: AddWatchArea.polygon needs at least 3 vertices, found 2',
      'AddWatchArea.name must not be empty',
      'SetPatrolArea needs a finite center and a finite, positive radius',
      'input scheduled for tick 90, but the simulation is already at tick 100',
    ].map((m) => refusalText(m));
    // Nor the engine's name for a track (F38).
    expect(words.filter((w) => /\btick\b|SetTrackPriority|AddWatchArea|SetPatrolArea|operator input|\bT\d+\.\d+/.test(w))).toEqual([]);
  });
});
