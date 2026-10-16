import { LINK, LINK_STRIDE } from '../transport/frame';
import { findTrack } from './linkSegments';

/*
 * Who holds an operator track: one rule for every view of custody (Task 4 review I-1). The map's symbol and its label
 * (`Symbols`), the HUD's custody figure (`hudMath`), the track card (`trackSnapshot`) and the drone it asks about
 * (`queriedDrone`), and the lists (`lists`) all read it here, so no two parts of the display disagree about a track. In
 * Picture and Truth the links are the station's (`Sim::custody_holders`: the drones it hears, by their last heartbeat);
 * under View as, the claims the viewed drone knows.
 */

/** The drones whose custody links reach a track, by kind, in link order: its custodians, and the drones handing it over. */
export interface Holders {
  custody: number[];
  handover: number[];
}

/** The drones holding track (origin, seq) by `links`: a link of kind 1 is a drone handing over, any other a custodian. */
export function holdersOf(links: Float32Array, origin: number, seq: number): Holders {
  const out: Holders = { custody: [], handover: [] };
  for (let i = 0; i + LINK_STRIDE <= links.length; i += LINK_STRIDE) {
    if (links[i + LINK.origin] !== origin || links[i + LINK.seq] !== seq) continue;
    (links[i + LINK.kind] === 1 ? out.handover : out.custody).push(links[i + LINK.drone]);
  }
  return out;
}

/**
 * The drone to ask about track (origin, seq) by `links` (`queriedDrone`: the track card's filter, NIS and custodian): its
 * first custodian in link order, else the first drone handing it over, which is then all there is to ask; null when no
 * link reaches it. `holdersOf`'s partition, read once (the final review's m-6).
 */
export function askedHolder(links: Float32Array, origin: number, seq: number): number | null {
  const h = holdersOf(links, origin, seq);
  return h.custody[0] ?? h.handover[0] ?? null;
}

/** The track a drone's custody link reaches, and whether the drone is handing it over. */
export interface Holding {
  origin: number;
  seq: number;
  handover: boolean;
}

/**
 * What drone `drone` holds by `links`, the same links `holdersOf` reads the other way: the track of its first link in
 * link order (a link of kind 1 handing it over), or null when no link leaves it. The Drones list names a drone's task
 * by it, so a drone holds a track exactly when it is among that track's holders.
 */
export function holdingOf(links: Float32Array, drone: number): Holding | null {
  for (let i = 0; i + LINK_STRIDE <= links.length; i += LINK_STRIDE) {
    if (links[i + LINK.drone] === drone) return { origin: links[i + LINK.origin], seq: links[i + LINK.seq], handover: links[i + LINK.kind] === 1 };
  }
  return null;
}

/**
 * Which of `tracks` (its first `count`, ascending by identity, as every frame holds them) are held, 1 in `out`: a track is
 * held while any custody link reaches it, a drone handing over included. Under make-before-break the drone handing over
 * still watches until the next custodian has the track (spec §7.2), so the map draws it held, the HUD counts it held and
 * the list puts it in Held. The one place that rule is written. Allocates nothing.
 */
export function heldInto(out: Uint8Array, tracks: Float32Array, count: number, links: Float32Array): Uint8Array {
  out.fill(0, 0, count);
  for (let i = 0; i + LINK_STRIDE <= links.length; i += LINK_STRIDE) {
    const t = findTrack(tracks, count, links[i + LINK.origin], links[i + LINK.seq]);
    if (t >= 0) out[t] = 1;
  }
  return out;
}

/**
 * How many custodians (custody links, not handovers: `holdersOf`'s `custody`) reach each of `tracks` (its first `count`),
 * into `out`: the short rule's count (`custodyClassOf`), read by the map's per-frame loop beside `heldInto`. Allocates nothing.
 */
export function custodiansInto(out: Uint8Array, tracks: Float32Array, count: number, links: Float32Array): Uint8Array {
  out.fill(0, 0, count);
  for (let i = 0; i + LINK_STRIDE <= links.length; i += LINK_STRIDE) {
    if (links[i + LINK.kind] === 1) continue;
    const t = findTrack(tracks, count, links[i + LINK.origin], links[i + LINK.seq]);
    if (t >= 0) out[t]++;
  }
  return out;
}

/** A degraded drone needs amber only when it is the sole heard custodian of its station track. */
export function custodyDependsOn(id: number, links: Float32Array): boolean {
  const holding = holdingOf(links, id);
  return holding !== null && !holding.handover && holdersOf(links, holding.origin, holding.seq).custody.length === 1;
}
