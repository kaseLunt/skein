import { DRONE, DRONE_STRIDE, FLEET, FLEET_STRIDE, RADIO_LINK, RADIO_LINK_STRIDE } from '../transport/frame';
import { type FrameCache, MAX_DRONES, findFleet } from './frameCache';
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
  /**
   * A weak row of this style is drawn whole anyway where one of its ends has no healthy two-way link (`hangsBy`): a drone
   * hanging by a weak thread, the attention signal D25 intends, as the owner ruled (design batch Q12).
   */
  weakShows: boolean;
  bridge?: boolean;
}

/**
 * The one table from RADIO_LINK flag bits to styles (M2 §9, D25, F41). The first rule whose bits are all set wins, so a
 * more specific rule goes first: a cut row keeps the radio's bits 1 and 2 though no traffic crosses it, so `cut` leads.
 * A bit no rule names is ignored; a row no rule matches takes `DEFAULT_KIND_STYLE`. A later slice (M2b reserves bit 16 for
 * a bridge flag) adds a flag by adding a rule here, with no change to the drawing code.
 */
export const LINK_STYLES: readonly { mask: number; style: LinkStyle }[] = [
  { mask: RADIO_FLAG.cut, style: { kind: 'cut', draw: 'broken', chevron: 0, selectedOnly: true, weakShows: false } },
  { mask: RADIO_FLAG.bridge | RADIO_FLAG.abUp | RADIO_FLAG.baUp, style: { kind: 'twoWay', draw: 'line', chevron: 0, selectedOnly: false, weakShows: true, bridge: true } },
  { mask: RADIO_FLAG.bridge | RADIO_FLAG.abUp, style: { kind: 'oneWayAB', draw: 'line', chevron: 1, selectedOnly: false, weakShows: true, bridge: true } },
  { mask: RADIO_FLAG.bridge | RADIO_FLAG.baUp, style: { kind: 'oneWayBA', draw: 'line', chevron: -1, selectedOnly: false, weakShows: true, bridge: true } },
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
export function cutCount(rows: ArrayLike<number>): number {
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
/**
 * Most segments per set each frame: a 51-node mesh writes at most 3,825 (all 1,275 rows one-way, at the selection). A
 * larger radio world can write more (the frame cache holds up to `MAX_DRONES` drones); a frame past it is cut at the
 * buffer's end, and the segments refused are counted (`CommsOut.cut`, `sceneStats.commsCut`), never dropped silently, as
 * the outlines' are (`sceneStats.outlineCut`; the final review's F-8).
 */
export const MAX_COMMS_SEGMENTS = 16384;

export interface CommsOut {
  /** Healthy and one-way links, chevrons included: drawn solid. */
  solid: Float32Array;
  /** Weak links, each whole: the dashed set (`WEAK_DASH_PX`). */
  weak: Float32Array;
  /** Cut links at the selection, each in two halves. */
  broken: Float32Array;
  /** With a selection, the solid and weak links that do not touch it: drawn at `DIM` (spec §9 rule 6; design batch Q13). */
  solidDim: Float32Array;
  weakDim: Float32Array;
  bridge: Float32Array;
  bridgeWeak: Float32Array;
  bridgeDim: Float32Array;
  bridgeWeakDim: Float32Array;
  counts: { solid: number; weak: number; broken: number; solidDim: number; weakDim: number; bridge: number; bridgeWeak: number; bridgeDim: number; bridgeWeakDim: number };
  /** The links drawn into the dim twins this frame, each once, its chevron not counted: what a selection set aside (Task 16). */
  dimLinks: number;
  /** The segments this frame's sets refused, each past its buffer's end (`MAX_COMMS_SEGMENTS`): 0 while every one fits. */
  cut: number;
  /** Scratch: per node id (0 the station), 1 where it ends a healthy two-way link this frame (`markHealthyEnds`). */
  healthy: Uint8Array;
}

/** Per node id, the station's 0 and every drone's, one byte: the healthy ends' scratch (`markHealthyEnds`). */
export const newHealthyEnds = (): Uint8Array => new Uint8Array(MAX_DRONES + 1);

export function newCommsOut(): CommsOut {
  const buf = () => new Float32Array(MAX_COMMS_SEGMENTS * 6);
  return { solid: buf(), weak: buf(), broken: buf(), solidDim: buf(), weakDim: buf(), bridge: buf(), bridgeWeak: buf(), bridgeDim: buf(), bridgeWeakDim: buf(), counts: { solid: 0, weak: 0, broken: 0, solidDim: 0, weakDim: 0, bridge: 0, bridgeWeak: 0, bridgeDim: 0, bridgeWeakDim: 0 }, dimLinks: 0, cut: 0, healthy: newHealthyEnds() };
}

/**
 * Mark in `healthy` (one byte per node id, the station's 0 among them) each end of a healthy two-way link in `rows`: a row of
 * kind `twoWay` that is neither weak nor cut (a cut row is read as cut first, whatever its radio bits). Every mark of an
 * earlier frame is cleared first. Allocates nothing.
 */
export function markHealthyEnds(rows: ArrayLike<number>, healthy: Uint8Array): void {
  healthy.fill(0);
  for (let o = 0; o + RADIO_LINK_STRIDE <= rows.length; o += RADIO_LINK_STRIDE) {
    const flags = rows[o + RADIO_LINK.flags];
    if (linkKind(flags) !== 'twoWay' || isWeak(flags)) continue;
    healthy[rows[o + RADIO_LINK.a]] = 1;
    healthy[rows[o + RADIO_LINK.b]] = 1;
  }
}

/** Whether node `a` or node `b`, a row's ends, has no healthy two-way link (`healthy`): it hangs by weaker links alone. */
const hangsBy = (healthy: Uint8Array, a: number, b: number): boolean => healthy[a] !== 1 || healthy[b] !== 1;

/**
 * Whether a row of style `st` is drawn with no drone selected (D25 as the owner ruled; design batch Q12): a one-way row
 * always, weak or not; a two-way row only where it is weak and one of its ends hangs by it (`hangs`); a cut row never.
 */
const shownUnselected = (st: LinkStyle, weak: boolean, hangs: boolean): boolean => st.draw !== 'none' && (!st.selectedOnly || (weak && st.weakShows && hangs));

/**
 * How many weak rows in `rows` are drawn only at the selection (the lens bar's `316 weak`, design batch Q12): weak rows of a
 * style a weak line would show whose two ends both have a healthy two-way link. Every row, whatever the selection, as
 * `cutCount` counts; a cut row counts as cut, never here. `healthy` is the scratch `markHealthyEnds` fills. Allocates nothing.
 */
export function weakUndrawnCount(rows: ArrayLike<number>, healthy: Uint8Array): number {
  markHealthyEnds(rows, healthy);
  let n = 0;
  for (let o = 0; o + RADIO_LINK_STRIDE <= rows.length; o += RADIO_LINK_STRIDE) {
    const flags = rows[o + RADIO_LINK.flags];
    const st = linkStyle(flags);
    const weak = isWeak(flags);
    if (st.draw !== 'none' && weak && st.weakShows && !shownUnselected(st, weak, hangsBy(healthy, rows[o + RADIO_LINK.a], rows[o + RADIO_LINK.b]))) n++;
  }
  return n;
}

/**
 * Truth's comms segments (M2 §9, D25 as F41 refined it and as the owner ruled; U7), three.js coordinates, six floats each,
 * at `mpp` m per px: one pass marks the ends of the healthy two-way links (`markHealthyEnds`), and a second draws. One-way
 * links solid with a chevron at the midpoint toward the end that hears, dotted when weak; a weak two-way link whole, into
 * the dashed set, where one of its ends has no healthy two-way link (the station an end as any drone), else only where it
 * touches `selected`; healthy two-way links only there; cut links only there, broken at the midpoint. While anything is
 * selected (`focused`: a track, too, which no link touches), a solid or weak link that does not touch `selected` goes to
 * its dim twin (`solidDim`, `weakDim`; design batch Q13), so the links that do, the fan, stand out; those links are counted
 * in `out.dimLinks`, each once. Node 0 stands at `station`, a drone at its true position (the drone layer), so a silent
 * drone's links end at its ghost. A segment past its set's buffer is refused and counted in `out.cut`. Returns the counts.
 * Allocates nothing.
 */
export function commsSegmentsInto(
  out: CommsOut,
  c: FrameCache,
  station: { x: number; y: number; z: number },
  selected: number | null,
  mpp: number,
  focused = selected !== null,
  badges: ReadonlyMap<number, number> | null = null,
): CommsOut['counts'] {
  const k = out.counts;
  k.solid = 0;
  k.weak = 0;
  k.broken = 0;
  k.solidDim = 0;
  k.weakDim = 0;
  k.bridge = 0; k.bridgeWeak = 0; k.bridgeDim = 0; k.bridgeWeakDim = 0;
  out.dimLinks = 0;
  out.cut = 0;
  const rows = c.radioLinks;
  markHealthyEnds(rows, out.healthy);
  for (let o = 0; o + RADIO_LINK_STRIDE <= rows.length; o += RADIO_LINK_STRIDE) {
    const a = rows[o + RADIO_LINK.a];
    const b = rows[o + RADIO_LINK.b];
    const flags = rows[o + RADIO_LINK.flags];
    const st = linkStyle(flags);
    const weak = isWeak(flags);
    const touches = selected !== null && (a === selected || b === selected);
    if (st.draw === 'none' || !(touches || shownUnselected(st, weak, hangsBy(out.healthy, a, b)))) continue;
    const badge = badges?.get(a);
    if (badge !== undefined && badge === badges?.get(b)) continue;
    // Each lens uses positions from the same knowledge as its link rows.
    if (c.radioSource === 'truth' ? a > c.droneCount || b > c.droneCount : (a !== 0 && findFleet(c.fleet, c.fleetCount, a) < 0) || (b !== 0 && findFleet(c.fleet, c.fleetCount, b) < 0)) continue;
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
      k.broken = put(out, out.broken, k.broken, x0, y0, z0, mx - ux * g, my, mz - uz * g);
      k.broken = put(out, out.broken, k.broken, mx + ux * g, my, mz + uz * g, x1, y1, z1);
      continue;
    }
    // Full where it touches the selection or nothing is selected; else its set's dim twin.
    const dim = focused && !touches;
    if (dim) out.dimLinks++;
    const set = st.bridge ? weak ? dim ? 'bridgeWeakDim' : 'bridgeWeak' : dim ? 'bridgeDim' : 'bridge' : weak ? dim ? 'weakDim' : 'weak' : dim ? 'solidDim' : 'solid';
    k[set] = put(out, out[set], k[set], x0, y0, z0, x1, y1, z1);
    if (st.chevron !== 0) {
      // The chevron points to the end that hears: b for a -> b. Its arms run back from the midpoint, 0.6 of their length aside.
      const sign = st.chevron;
      const dx = ux * sign;
      const dz = uz * sign;
      const arm = CHEVRON_PX * mpp;
      const arrow = st.bridge ? dim ? 'bridgeDim' : 'bridge' : dim ? 'solidDim' : 'solid';
      const buf = out[arrow];
      let n = k[arrow];
      n = put(out, buf, n, mx, my, mz, mx - (dx - dz * 0.6) * arm, my, mz - (dz + dx * 0.6) * arm);
      n = put(out, buf, n, mx, my, mz, mx - (dx + dz * 0.6) * arm, my, mz - (dz - dx * 0.6) * arm);
      k[arrow] = n;
    }
  }
  return k;
}

/** One segment into `buf` at segment `n`, unless full, when it is refused and counted in `out.cut`; the next free segment. */
function put(out: CommsOut, buf: Float32Array, n: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number {
  if ((n + 1) * 6 > buf.length) {
    out.cut++;
    return n;
  }
  const o = n * 6;
  buf[o] = x0;
  buf[o + 1] = y0;
  buf[o + 2] = z0;
  buf[o + 3] = x1;
  buf[o + 4] = y1;
  buf[o + 5] = z1;
  return n + 1;
}

/** The station anchor or a drone's position in the link rows' knowledge source. */
const endX = (c: FrameCache, s: { x: number }, id: number) => id === 0 ? s.x : c.radioSource === 'truth' ? c.drones[(id - 1) * DRONE_STRIDE + DRONE.e] : c.fleet[findFleet(c.fleet, c.fleetCount, id) * FLEET_STRIDE + FLEET.e];
const endY = (c: FrameCache, s: { y: number }, id: number) => id === 0 ? s.y : c.radioSource === 'truth' ? c.drones[(id - 1) * DRONE_STRIDE + DRONE.u] : c.fleet[findFleet(c.fleet, c.fleetCount, id) * FLEET_STRIDE + FLEET.u];
const endZ = (c: FrameCache, s: { z: number }, id: number) => id === 0 ? s.z : c.radioSource === 'truth' ? -c.drones[(id - 1) * DRONE_STRIDE + DRONE.n] : -c.fleet[findFleet(c.fleet, c.fleetCount, id) * FLEET_STRIDE + FLEET.n];
