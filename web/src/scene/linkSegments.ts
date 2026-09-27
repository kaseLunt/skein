import { FLEET, FLEET_STRIDE, LINK, LINK_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';
import { findFleet } from './frameCache';

/** How many segments `linkSegmentsInto` wrote into each buffer. */
export interface LinkCounts {
  custody: number;
  handover: number;
}

/** The index of the operator track with identity (origin, seq), or -1. Tracks ascend by identity. */
export function findTrack(tracks: Float32Array, count: number, origin: number, seq: number): number {
  let lo = 0;
  let hi = count - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const o = tracks[mid * TRACK_STRIDE + TRACK.origin];
    const s = tracks[mid * TRACK_STRIDE + TRACK.seq];
    if (o === origin && s === seq) return mid;
    if (o < origin || (o === origin && s < seq)) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

/** Which links to write: (drone, origin, seq) of each. */
export type LinkFilter = (drone: number, origin: number, seq: number) => boolean;

const EVERY_LINK: LinkFilter = () => true;

/**
 * Custody links (spec §7.2) as line segments in three.js coordinates, from each custodian drone,
 * where `fleet` puts it (the ground station's fleet picture, or under View as the viewed drone's
 * own navigation), to the track of `tracks` it holds, lifted `lift` metres at the track end. Only
 * links `keep` accepts are written (focus and context splits them),
 * and links whose drone or track is not in this frame are skipped. Custody links go to `custody`,
 * links of drones handing over (make-before-break) to `handover`; each segment is six floats.
 * Reads `links` in place and writes into preallocated buffers, so the frame loop never allocates.
 */
export function linkSegmentsInto(
  custody: Float32Array,
  handover: Float32Array,
  counts: LinkCounts,
  links: Float32Array,
  fleet: Float32Array,
  fleetCount: number,
  tracks: Float32Array,
  trackCount: number,
  lift: number,
  keep: LinkFilter = EVERY_LINK,
): LinkCounts {
  counts.custody = 0;
  counts.handover = 0;
  for (let i = 0; i + LINK_STRIDE <= links.length; i += LINK_STRIDE) {
    if (!keep(links[i + LINK.drone], links[i + LINK.origin], links[i + LINK.seq])) continue;
    const d = findFleet(fleet, fleetCount, links[i + LINK.drone]);
    const t = findTrack(tracks, trackCount, links[i + LINK.origin], links[i + LINK.seq]);
    if (d < 0 || t < 0) continue;
    const isHandover = links[i + LINK.kind] === 1;
    const out = isHandover ? handover : custody;
    const k = isHandover ? counts.handover : counts.custody;
    if ((k + 1) * 6 > out.length) continue;
    const od = d * FLEET_STRIDE;
    const ot = t * TRACK_STRIDE;
    const o = k * 6;
    out[o] = fleet[od + FLEET.e];
    out[o + 1] = fleet[od + FLEET.u];
    out[o + 2] = -fleet[od + FLEET.n];
    out[o + 3] = tracks[ot + TRACK.e];
    out[o + 4] = tracks[ot + TRACK.u] + lift;
    out[o + 5] = -tracks[ot + TRACK.n];
    if (isHandover) counts.handover++;
    else counts.custody++;
  }
  return counts;
}
