import { ownName } from './trackNames';

/*
 * An engine refusal in the operator's words (cold visitor #10). The engine explains a refused input
 * in its own vocabulary, ticks and input types (`SimError`'s `Display`, `OperatorInput::validate`);
 * the operator reads the run's end, the form's parts and the track by name. React-free, so each
 * wording is unit-tested; the smoke suite sends real refusals through it, so a change in the
 * engine's words shows there.
 */

/** Why nothing more can be applied at the run's end: the view's own refusal and the engine's alike. */
export const RUN_ENDED = 'the run has ended, so nothing more can be applied';
/** The tooltip of every control that applies an order, off at the run's end (Watch area, Set high priority: Task 12d B3). */
export const RUN_ENDED_TITLE = 'The run has ended: nothing more can be applied';

/** `SimError::InputAfterEnd`: an input for a tick after the run's last. */
const AFTER_END = /^the run ends at tick \d+; an input for tick \d+ would never be applied$/;
/** `SimError::InputInPast`: an input for a tick the engine has passed. */
const IN_PAST = /^input scheduled for tick \d+, but the simulation is already at tick \d+$/;
/** `SimError::InvalidInput`: the reason `OperatorInput::validate` (or the picture check) gave. */
const INVALID = 'invalid operator input: ';

/** `SetTrackPriority`'s track field: the reason after it starts with the track as the engine names it (`ENGINE_TRACK`). */
const TRACK_FIELD = /^SetTrackPriority\.track /;
/** The engine's name for a track: `T12.3` is origin 12, sequence 3. The operator never reads it (F38). */
const ENGINE_TRACK = /^T(\d+)\.(\d+)/;

/** The input fields an invalid input's reason starts with, as the operator knows them. */
const FIELDS: [RegExp, string][] = [
  [TRACK_FIELD, ''],
  [/^AddWatchArea\.polygon /, 'the outline '],
  [/^AddWatchArea\.name /, 'the name '],
  [/^AddWatchArea\.priority /, 'the priority weight '],
  [/^SetPatrolArea /, 'the patrol area '],
];

/**
 * The reason a refusal gives the operator: the run's end as `RUN_ENDED`, an invalid input's reason
 * with its field named as the form names it (`the outline`, and points rather than vertices), and a
 * track by its name alone: `name`, as the operator names it (`T039`, F38), or without one its own
 * identity (`D12·#3`), never the engine's `T12.3`. An invalid input's reason comes with `SimError`'s
 * prefix, or without it where the WASM API checks `OperatorInput::validate` first. A refusal it does
 * not know passes through as it is.
 */
export function refusalText(message: string, name?: string): string {
  if (AFTER_END.test(message)) return RUN_ENDED;
  if (IN_PAST.test(message)) return 'it came after the moment it was for had passed';
  let reason = message.startsWith(INVALID) ? message.slice(INVALID.length) : message;
  const field = FIELDS.find(([name]) => name.test(reason));
  if (!field) return reason;
  reason = reason.replace(field[0], field[1]);
  if (field[0] === TRACK_FIELD) reason = reason.replace(ENGINE_TRACK, (_, origin: string, seq: string) => name ?? ownName({ origin: Number(origin), seq: Number(seq) }));
  return reason
    .replace(/\bvertices\b/g, 'points')
    .replace(/\ba non-finite vertex\b/g, 'a point that is not a number')
    .replace(/\bvertex\b/g, 'point');
}
