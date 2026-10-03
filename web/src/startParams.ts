/** The scenario the app opens without `?scenario=`. */
import { decodeExercise, decodeInput } from './transport/decode';
import type { RecordedInput } from './transport/types';
export const DEFAULT_SCENARIO = '/valley-watch.json';

/** The scenario and seed the URL asks for (`?scenario=…&seed=…`). */
export function startParams(search: string = window.location.search): { scenario: string; seed: bigint } {
  const q = new URLSearchParams(search);
  return { scenario: q.get('scenario') ?? DEFAULT_SCENARIO, seed: BigInt(q.get('seed') ?? '1') };
}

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
