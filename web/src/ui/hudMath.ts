import { findTrack } from '../scene/linkSegments';
import type { Lens, Selection } from '../state/store';
import { DRONE, DRONE_STRIDE, LINK, LINK_STRIDE, TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE } from '../transport/frame';
import type { TrackId } from '../transport/types';

/*
 * The HUD's figures (spec §7.6), computed from one engine frame. Pure, so each definition is
 * unit-tested rather than recomputed by the test.
 */

/**
 * The operator picture's custody figure: how many distinct operator tracks a custody link reaches
 * (custody or handover). More than the vehicles declared means duplicate tracks; the count is not
 * clamped to the declared vehicles.
 * The links are drone state, as in every lens (plan departure 5): the station does not keep the
 * drones' claims.
 */
export function heldTracks(tracks: Float32Array, links: Float32Array): number {
  const count = Math.floor(tracks.length / TRACK_STRIDE);
  const seen = new Set<number>();
  for (let i = 0; i + LINK_STRIDE <= links.length; i += LINK_STRIDE) {
    const t = findTrack(tracks, count, links[i + LINK.origin], links[i + LINK.seq]);
    if (t >= 0) seen.add(t);
  }
  return seen.size;
}

/** The operator tracks no custody link reaches (links from drone state, plan departure 5), in identity order. */
export function unheldTracks(tracks: Float32Array, links: Float32Array): TrackId[] {
  const out: TrackId[] = [];
  for (let o = 0; o + TRACK_STRIDE <= tracks.length; o += TRACK_STRIDE) {
    const origin = tracks[o + TRACK.origin];
    const seq = tracks[o + TRACK.seq];
    let held = false;
    for (let i = 0; i + LINK_STRIDE <= links.length && !held; i += LINK_STRIDE) {
      held = links[i + LINK.origin] === origin && links[i + LINK.seq] === seq;
    }
    if (!held) out.push({ origin, seq });
  }
  return out;
}

/** The evaluator's figure (Truth lens): vehicles an operator track holds under the custody rule. */
export function evaluatorHeld(vehicles: Float32Array): number {
  let n = 0;
  for (let o = 0; o + VEHICLE_STRIDE <= vehicles.length; o += VEHICLE_STRIDE) if (vehicles[o + VEHICLE.holderOrigin] >= 0) n++;
  return n;
}

/**
 * The evaluator's custody rule in words: spec §6.8, with the age limit of `CUSTODY_RULE`
 * (`skein_engine::evaluator`, `MaxAge { max_age_s: 5.0 }`) and the assignment that pairs a
 * vehicle with one track.
 */
export const CUSTODY_RULE_TEXT =
  "an operator track has the vehicle's true position inside its 3σ gate, a contributing measurement at most 5 s old, and is associated with that vehicle";

/** How the custody figure is inked: plain at or above the declared vehicles, amber below them, grey as the evaluator's. */
export type CustodyTone = 'held' | 'short' | 'truth';

export interface CustodyFigure {
  /** After the dot: `11/12 held`, `13/12 · duplicates` or `10/12 in custody · evaluator`. */
  text: string;
  tone: CustodyTone;
  /** The tooltip: what each number counts. */
  title: string;
}

/**
 * The HUD's custody figure (spec §7.6, "11/12 held"). N is the operator tracks held (`heldTracks`),
 * or in Truth the evaluator's count (`evaluatorHeld`), and says so; the Picture and View-as lenses
 * show the operator's figure. V is the vehicle count the scenario declares: exercise metadata, not
 * something the station senses, and the tooltip says so.
 */
export function custodyFigure(f: { lens: Lens; held: number; evaluator: number; unheld: number; declared: number }): CustodyFigure {
  const declared = `${f.declared} declared in the exercise (scenario data, not sensed)`;
  if (f.lens === 'truth') {
    return {
      text: `${f.evaluator}/${f.declared} in custody · evaluator`,
      tone: 'truth',
      title: `The evaluator's count, from truth: vehicles held under the custody rule (${CUSTODY_RULE_TEXT}) · vehicles: ${declared}`,
    };
  }
  const duplicates = f.held > f.declared;
  const click = f.unheld > 0 ? ' · click to select the next unheld track' : '';
  return {
    text: duplicates ? `${f.held}/${f.declared} · duplicates` : `${f.held}/${f.declared} held`,
    tone: f.held < f.declared ? 'short' : 'held',
    title:
      `Operator tracks a drone holds in custody: ${f.held}, ${f.unheld} unheld · vehicles: ${declared}` +
      (duplicates ? ' · more tracks than vehicles: duplicate tracks' : '') +
      click,
  };
}


export interface CustodyBreakdown {
  /** Beside the short figure: `1 unheld · 1 untracked`, `2 unheld` or `2 untracked`. */
  text: string;
  /** The tooltip: what each count counts, and what the station cannot know. */
  title: string;
}

/**
 * Why the custody figure is short, in the Picture lens (Truth shows the evaluator's count): the
 * operator tracks no drone holds (`unheld`, which a click on the figure cycles through), and the
 * declared vehicles no operator track stands for (`untracked`). The station cannot tell a
 * duplicate track from a second vehicle, so declared minus tracks is only a floor on the vehicles
 * without a track: the tooltip says "at least", and with as many tracks as vehicles or more no
 * count of untracked vehicles is claimed. Null unless the figure is short.
 */
export function custodyBreakdown(f: { lens: Lens; held: number; unheld: number; declared: number }): CustodyBreakdown | null {
  if (f.lens !== 'picture' || f.held >= f.declared) return null;
  const tracks = f.held + f.unheld;
  const untracked = f.declared - tracks;
  const text: string[] = [];
  const title: string[] = [];
  if (f.unheld > 0) {
    text.push(`${f.unheld} unheld`);
    title.push(`${f.unheld} operator track${f.unheld === 1 ? '' : 's'} no drone holds (a click on the figure selects each in turn)`);
  }
  if (untracked > 0) {
    text.push(`${untracked} untracked`);
    title.push(
      `at least ${untracked} of the ${f.declared} declared vehicles ${untracked === 1 ? 'has' : 'have'} no operator track ` +
        `(${f.declared} declared, ${tracks} tracks; a duplicate track would hide one more)`,
    );
  } else {
    title.push(
      `${tracks} operator track${tracks === 1 ? '' : 's'} for ${f.declared} declared vehicles: whether any vehicle has no track is not known, ` +
        'since a duplicate track can stand in for it',
    );
  }
  return { text: text.join(' · '), title: title.join(' · ') };
}

/** One sample of the custody figure: its value, the lens it was read in, and the seeks so far. */
export interface FigureSample {
  n: number;
  lens: Lens;
  /** Discontinuities (starts and seeks) seen up to this sample. */
  jumps: number;
}

/**
 * Whether the figure fell from `prev` to `next` as the timeline played, short of the `declared`
 * vehicles (spec §9 rule 8: one pulse on a state change): the same count (the operator's or the
 * evaluator's), no seek in between. A fall that leaves the count at or above the declared vehicles
 * (a duplicate track merged, 13 to 12) does not pulse, though in Picture a duplicate can mask a loss.
 */
export function fell(prev: FigureSample | null, next: FigureSample, declared: number): boolean {
  if (!prev || prev.jumps !== next.jumps) return false;
  if ((prev.lens === 'truth') !== (next.lens === 'truth')) return false;
  return next.n < prev.n && next.n < declared;
}

/**
 * The unheld track a click on the custody figure selects: the first after the selected track in
 * identity order, wrapping round, so clicks cycle through them; the first when no track is selected.
 */
export function nextUnheld(unheld: TrackId[], selection: Selection | null): TrackId | null {
  if (unheld.length === 0) return null;
  if (selection?.kind !== 'track') return unheld[0];
  const { origin, seq } = selection;
  return unheld.find((t) => t.origin > origin || (t.origin === origin && t.seq > seq)) ?? unheld[0];
}

export interface FleetCounts {
  custody: number;
  handover: number;
  search: number;
  idle: number;
}

/**
 * The fleet by activity (spec §7.6): custody, handing over, searching, and the rest (idle or on
 * patrol). Activity codes are drone state (plan departure 5), not station knowledge.
 */
export function fleetCounts(drones: Float32Array): FleetCounts {
  const c: FleetCounts = { custody: 0, handover: 0, search: 0, idle: 0 };
  for (let o = 0; o + DRONE_STRIDE <= drones.length; o += DRONE_STRIDE) {
    const a = drones[o + DRONE.activity];
    if (a === 3) c.custody++;
    else if (a === 4) c.handover++;
    else if (a === 2) c.search++;
    else c.idle++;
  }
  return c;
}

/** The fleet bar's words: drones in custody (handing over included) and searching; the tooltip splits them. */
export function fleetSummary(c: FleetCounts): { text: string; title: string } {
  return {
    text: `${c.custody + c.handover} custody · ${c.search} search`,
    title: `${c.custody} holding · ${c.handover} handing over · ${c.search} searching · ${c.idle} idle or on patrol`,
  };
}

/** Message rate per drone-second over this window of simulated time, s. */
export const RATE_WINDOW_S = 10;

/** One sample of the drones' cumulative message count. */
export interface MessageSample {
  tick: number;
  messages: number;
}

/**
 * Messages per drone per second (spec §7.6) over the last `RATE_WINDOW_S` of `history` (samples
 * in tick order), or `null` before two samples a second apart exist. The baseline is the latest
 * sample at or before the window's start (the earliest while the window is not yet full), so the
 * span covers the window, up to one sample interval more: sparse samples at 16× still leave one.
 */
export function messageRate(history: MessageSample[], drones: number, tickHz: number): number | null {
  if (history.length < 2 || drones === 0) return null;
  const last = history[history.length - 1];
  const start = last.tick - RATE_WINDOW_S * tickHz;
  let first = history[0];
  for (const s of history) {
    if (s.tick > start) break;
    first = s;
  }
  const seconds = (last.tick - first.tick) / tickHz;
  if (seconds < 1) return null;
  return (last.messages - first.messages) / seconds / drones;
}
