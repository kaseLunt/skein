import type { OperatorInput, TrackId, Vec2 } from './types';

/*
 * The operator inputs the web app builds, in the exact JSON shape `skein_model::msg::OperatorInput`
 * reads. `contract.test.ts` builds its inputs here and compares them with the Rust-generated
 * `fixtures/inputs.json`, so the app sends what the engine decodes.
 */

/**
 * Add a priority watch area (`OperatorInput::AddWatchArea`). The engine refuses a blank name, a
 * priority that is not positive and a polygon of fewer than 3 finite vertices.
 */
export function watchAreaInput(name: string, polygon: readonly Vec2[], priority: number): OperatorInput {
  return { AddWatchArea: { name, priority, polygon: polygon.map((v) => ({ e: v.e, n: v.n })) } };
}

/** Set or clear high priority for an operator track (`OperatorInput::SetTrackPriority`). */
export function trackPriorityInput(track: TrackId, high: boolean): OperatorInput {
  return { SetTrackPriority: { track: { origin: track.origin, seq: track.seq }, high } };
}
