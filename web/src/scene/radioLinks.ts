import { DRONE, DRONE_STRIDE, RADIO_LINK, RADIO_LINK_STRIDE } from '../transport/frame';
import type { FrameCache } from './frameCache';
// LINK_STYLES begin: from here to its end marker is the one place in the app a RADIO_LINK flag bit is read (radioLinks.test.ts).
import { RADIO_FLAG } from '../transport/frame';

export type LinkKind = 'cut' | 'twoWay' | 'oneWayAB' | 'oneWayBA' | 'down';

/** How a row is drawn (M2a Task 11): the renderer reads these fields and never a flag bit. */
export interface LinkStyle {
  kind: LinkKind;
  /** `'none'`: not drawn; `'line'`: one segment; `'broken'`: two halves with a break at the midpoint. */
  draw: 'none' | 'line' | 'broken';
  /** A chevron at the midpoint toward the end that hears: 1 toward `b`, -1 toward `a`, 0 none. */
  chevron: -1 | 0 | 1;
  /** Drawn only where the row touches the selected drone. */
  selectedOnly: boolean;
  /** A weak row of this style is drawn whole anyway (the weak line is the attention signal, D25). */
  weakShows: boolean;
}

/**
 * The one table from RADIO_LINK flag bits to styles (M2 §9, D25, F41). The first rule whose bits are all set wins, so a
 * more specific rule goes first: a cut row keeps the radio's bits 1 and 2 though no traffic crosses it, so `cut` leads.
 * A bit no rule names is ignored; a row no rule matches takes `DEFAULT_KIND_STYLE`. A later slice (M2b reserves bit 16 for
 * a bridge flag) adds a flag by adding a rule here, with no change to the drawing code.
 */
export const LINK_STYLES: readonly { mask: number; style: LinkStyle }[] = [
  { mask: RADIO_FLAG.cut, style: { kind: 'cut', draw: 'broken', chevron: 0, selectedOnly: true, weakShows: false } },
  { mask: RADIO_FLAG.abUp | RADIO_FLAG.baUp, style: { kind: 'twoWay', draw: 'line', chevron: 0, selectedOnly: true, weakShows: true } },
  { mask: RADIO_FLAG.abUp, style: { kind: 'oneWayAB', draw: 'line', chevron: 1, selectedOnly: false, weakShows: true } },
  { mask: RADIO_FLAG.baUp, style: { kind: 'oneWayBA', draw: 'line', chevron: -1, selectedOnly: false, weakShows: true } },
];
/** A row no rule matches (no direction up, or only bits this build does not know): down, not drawn. */
export const DEFAULT_KIND_STYLE: LinkStyle = { kind: 'down', draw: 'none', chevron: 0, selectedOnly: false, weakShows: false };
/** The bits that mark a row weak: its weaker up direction is below the weak line (19 dB, D25), so packet error is non-zero. */
const WEAK_MASK = RADIO_FLAG.weak;
// LINK_STYLES end

/** The style of `flags` in `rules`: the first rule all of whose bits are set, else the default. */
export function linkStyleIn(rules: readonly { mask: number; style: LinkStyle }[], flags: number): LinkStyle {
  for (const r of rules) if ((flags & r.mask) === r.mask) return r.style;
  return DEFAULT_KIND_STYLE;
}

/** A RADIO_LINK row's style (M2a Task 11), from `LINK_STYLES`. */
export const linkStyle = (flags: number): LinkStyle => linkStyleIn(LINK_STYLES, flags);

/** A RADIO_LINK row's kind. */
export const linkKind = (flags: number): LinkKind => linkStyle(flags).kind;

/** Whether the row is weak: below the weak line (D25). */
export const isWeak = (flags: number): boolean => (flags & WEAK_MASK) !== 0;

/** How many rows a script cut (the lens bar's count, U7). */
export function cutCount(rows: Float32Array): number {
  let n = 0;
  for (let o = 0; o + RADIO_LINK_STRIDE <= rows.length; o += RADIO_LINK_STRIDE) if (linkKind(rows[o + RADIO_LINK.flags]) === 'cut') n++;
  return n;
}

/**
 * A weak link's dash, CSS px: dotted, as F41 draws weak links, by M1.5c Task 12's dynamic dash (the dead-reckoned tail's
 * `{ on: 1.5, gap: 3 }`), so a weak link is one segment whatever the zoom and the GPU draws the dots.
 */
export const WEAK_DASH_PX = { on: 1.5, gap: 3 };
/** A one-way link's chevron: its arms' length, CSS px. */
const CHEVRON_PX = 7;
/** A cut link's break at its midpoint, CSS px. */
const BREAK_PX = 12;
/** Most segments per set each frame: a 51-node mesh writes at most 3,825 (all 1,275 rows one-way, at the selection). */
export const MAX_COMMS_SEGMENTS = 16384;

export interface CommsOut {
  /** Healthy and one-way links, chevrons included: drawn solid. */
  solid: Float32Array;
  /** Weak links, each whole: the dashed set (`WEAK_DASH_PX`). */
  weak: Float32Array;
  /** Cut links at the selection, each in two halves. */
  broken: Float32Array;
  counts: { solid: number; weak: number; broken: number };
}

export function newCommsOut(): CommsOut {
  const buf = () => new Float32Array(MAX_COMMS_SEGMENTS * 6);
  return { solid: buf(), weak: buf(), broken: buf(), counts: { solid: 0, weak: 0, broken: 0 } };
}

/**
 * Truth's comms segments (M2 §9, D25 as F41 refined it; U7), three.js coordinates, six floats each, at `mpp` m per px:
 * weak links whole, into the dashed set; one-way links solid with a chevron at the midpoint toward the end that hears;
 * healthy two-way links only where they touch `selected`; cut links only there, broken at the midpoint. Node 0 stands at
 * `station`, a drone at its true position (the drone layer), so a silent drone's links end at its ghost. Returns the
 * counts. Allocates nothing.
 */
export function commsSegmentsInto(out: CommsOut, c: FrameCache, station: { x: number; y: number; z: number }, selected: number | null, mpp: number): CommsOut['counts'] {
  const k = out.counts;
  k.solid = 0;
  k.weak = 0;
  k.broken = 0;
  const rows = c.radioLinks;
  for (let o = 0; o + RADIO_LINK_STRIDE <= rows.length; o += RADIO_LINK_STRIDE) {
    const a = rows[o + RADIO_LINK.a];
    const b = rows[o + RADIO_LINK.b];
    const flags = rows[o + RADIO_LINK.flags];
    const st = linkStyle(flags);
    const weak = isWeak(flags);
    const touches = selected !== null && (a === selected || b === selected);
    if (st.draw === 'none' || (st.selectedOnly && !touches && !(weak && st.weakShows))) continue;
    // Ends: the station's anchor, or a drone's true position; a row naming a drone the frame does not hold is skipped.
    if (a > c.droneCount || b > c.droneCount) continue;
    const x0 = endX(c, station, a);
    const y0 = endY(c, station, a);
    const z0 = endZ(c, station, a);
    const x1 = endX(c, station, b);
    const y1 = endY(c, station, b);
    const z1 = endZ(c, station, b);
    const len = Math.hypot(x1 - x0, z1 - z0) || 1;
    const ux = (x1 - x0) / len;
    const uz = (z1 - z0) / len;
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    const mz = (z0 + z1) / 2;
    if (st.draw === 'broken') {
      const g = (BREAK_PX * mpp) / 2;
      k.broken = put(out.broken, k.broken, x0, y0, z0, mx - ux * g, my, mz - uz * g);
      k.broken = put(out.broken, k.broken, mx + ux * g, my, mz + uz * g, x1, y1, z1);
      continue;
    }
    if (weak) k.weak = put(out.weak, k.weak, x0, y0, z0, x1, y1, z1);
    else k.solid = put(out.solid, k.solid, x0, y0, z0, x1, y1, z1);
    if (st.chevron !== 0) {
      // The chevron points to the end that hears: b for a -> b. Its arms run back from the midpoint, 0.6 of their length aside.
      const sign = st.chevron;
      const dx = ux * sign;
      const dz = uz * sign;
      const arm = CHEVRON_PX * mpp;
      k.solid = put(out.solid, k.solid, mx, my, mz, mx - (dx - dz * 0.6) * arm, my, mz - (dz + dx * 0.6) * arm);
      k.solid = put(out.solid, k.solid, mx, my, mz, mx - (dx + dz * 0.6) * arm, my, mz - (dz - dx * 0.6) * arm);
    }
  }
  return k;
}

/** One segment into `buf` at segment `n`, unless full; the next free segment. */
function put(buf: Float32Array, n: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number {
  if ((n + 1) * 6 > buf.length) return n;
  const o = n * 6;
  buf[o] = x0;
  buf[o + 1] = y0;
  buf[o + 2] = z0;
  buf[o + 3] = x1;
  buf[o + 4] = y1;
  buf[o + 5] = z1;
  return n + 1;
}

/** Where node `id` stands, three.js coordinates: the station's anchor for 0, else the drone's true position. */
const endX = (c: FrameCache, s: { x: number }, id: number) => (id === 0 ? s.x : c.drones[(id - 1) * DRONE_STRIDE + DRONE.e]);
const endY = (c: FrameCache, s: { y: number }, id: number) => (id === 0 ? s.y : c.drones[(id - 1) * DRONE_STRIDE + DRONE.u]);
const endZ = (c: FrameCache, s: { z: number }, id: number) => (id === 0 ? s.z : -c.drones[(id - 1) * DRONE_STRIDE + DRONE.n]);
