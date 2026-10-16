import { decodeExercise, decodeInput } from './transport/decode';
import type { RecordedInput } from './transport/types';
import { probeRequested } from './probe/observe';

/** The scenario the app opens without `?scenario=`. */
export const DEFAULT_SCENARIO = '/valley-watch.json';

/** The scenario and seed the URL asks for (`?scenario=…&seed=…`). */
export function startParams(search: string = window.location.search): { scenario: string; seed: bigint } {
  const q = new URLSearchParams(search);
  return { scenario: q.get('scenario') ?? DEFAULT_SCENARIO, seed: BigInt(q.get('seed') ?? '1') };
}

/**
 * URL flags for tests, captures, devices and shared links (U14), applied once when a session starts: `?lens=truth`,
 * `?comms=1`, and `?at=<s>`, a simulated second to seek to. View as needs a drone, so `?lens=view` is ignored; a negative or
 * unreadable `at` is too. `play` is whether the session plays at its start: it does, as at any start, unless `at` opens a
 * scene, which stays paused at that second so it can be read, until Space or the Play control plays it. The Ã‚§8.2 probe
 * (`?probe=1`, `?probe=light`) plays from `at`, as its measured playback starts there (`playbackTick`).
 */
export function startFlags(search: string = window.location.search): { lens: 'picture' | 'truth'; comms: boolean; at: number | null; play: boolean } {
  const q = new URLSearchParams(search);
  const raw = Number(q.get('at') ?? NaN);
  const at = Number.isFinite(raw) && raw >= 0 ? raw : null;
  return { lens: q.get('lens') === 'truth' ? 'truth' : 'picture', comms: q.get('comms') === '1', at, play: at === null || probeRequested(search) !== null };
}

/** Mixed operator/exercise inputs for exact replay, validated before reaching the worker. */
export function replayInputs(search: string = window.location.search): RecordedInput[] {
  const raw: unknown = JSON.parse(new URLSearchParams(search).get('inputs') ?? '[]');
  if (!Array.isArray(raw)) throw new Error('Replay inputs must be a list');
  return raw.map((r: unknown) => {
    if (!r || typeof r !== 'object' || !('tick' in r) || !Number.isSafeInteger(r.tick) || Number(r.tick) <= 0) throw new Error('Replay input has an invalid tick');
    if ('exercise' in r && !('input' in r)) return {tick: Number(r.tick), exercise: decodeExercise(r.exercise)};
    if ('input' in r && !('exercise' in r)) return {tick: Number(r.tick), input: decodeInput(r.input)};
    throw new Error('Replay entry must contain exactly one input or exercise');
  });
}
