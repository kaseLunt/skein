import type { Holders } from './holders';

/*
 * A track's state as every view of it reads it (M1.5c, C3; standards ruling 3): its symbol and ink (`Symbols`, `Tracks`,
 * the trails), its label (`labels`), its list row (`lists`), its card (`trackCard`) and the alert derivation (`alerts`).
 * Each rule is written once, here, so every view changes on the same tick, as `holders.ts` is for who holds it.
 */

/**
 * A track is fresh under this age, s, and stale from it: two levels at constant hue, never a ramp (OD22). The engine's
 * `TrackStale` threshold (`ViewConfig.stale_after_s`, pinned by `contract.test.ts`).
 */
export const FRESH_S = 10;

/** Half a tick at the engine's 10 Hz (`skein_engine::TICK_HZ`), s: the frame carries an age as f32 seconds of whole ticks. */
export const HALF_TICK_S = 0.05;

/**
 * Whether a track of age `ageS` (since its last measurement) is stale, counted in whole ticks as the engine counts them:
 * every age a view reads is whole ticks (the display frame takes the newer frame's, `interpolateTracksInto`; View as ages
 * by whole ticks, `viewAgeAt`), and the half tick absorbs float error, never a tick (`trackState.test.ts`).
 */
export function isStale(ageS: number): boolean {
  return ageS >= FRESH_S - HALF_TICK_S;
}

/** A track's custody against its slots (`skein_engine::sim`'s `CustodyClass`, the same rule). */
export type CustodyClass = 'met' | 'short' | 'unheld';

/**
 * The custody rule, written once (C3): unheld when no custody link reaches the track (`linked` false); short with at least
 * one custodian and fewer than its `slots`; else met. A drone handing over holds the track (make-before-break) but is no
 * custodian: a track only a handover reaches is met (M1.5b Task 4 review I-1); one custodian and a handover of 2 slots is
 * short. The engine's `CustodyShort` and `CustodyMet` follow the same rule (`custody_class`, whose unit test's cases
 * `trackState.test.ts` repeats, and `transition_events_agree_with_the_frame_layers_on_every_tick`). Counts, so the map's
 * per-frame loop (`Symbols`, from per-track counts such as `heldInto`'s) reads it without allocating.
 */
export function custodyClassOf(custodians: number, linked: boolean, slots: number): CustodyClass {
  if (!linked) return 'unheld';
  return custodians > 0 && custodians < slots ? 'short' : 'met';
}

/** A track's custody against its slots from its holders (`holders.ts`): `custodyClassOf` over their counts. */
export function custodyClass(h: Holders, slots: number): CustodyClass {
  return custodyClassOf(h.custody.length, h.custody.length + h.handover.length > 0, slots);
}

/**
 * How many custodians hold a track past its `slots`: 0 at or under them. The frame's links say who holds it, never why:
 * drones each holding their own track of one vehicle, which the station's picture joins into this one (`custody_holders`
 * in `frame.rs` links each drone's own track to the nearest operator track); two drones that claimed one slot in the same
 * round, until each hears the other; or a handover not yet settled. Its custody is met (`custodyClassOf`); the card counts
 * its slots met and the custodians past them, `1 of 1 · +1 holding`, never `2 of 1`, and names no cause (M1.5d Task 12a).
 */
export function custodiansPastSlots(custodians: number, slots: number): number {
  return custodians > slots ? custodians - slots : 0;
}

/**
 * Whether a track's symbol carries the attention mark (design §4.5, F44): at once while unheld, as in M1; while stale; and
 * while its custody entry is open (`shortOpen`: short of its slots for 10 s, the alert derivation's on-delay).
 */
export function needsMark(held: boolean, stale: boolean, shortOpen: boolean): boolean {
  return !held || stale || shortOpen;
}
