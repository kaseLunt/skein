import { heldInto } from '../scene/holders';
import type { Lens, Selection } from '../state/store';
import { CONTACT, CONTACT_STRIDE, TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE, droneState } from '../transport/frame';
import type { CustodyView, TrackId } from '../transport/types';
import { formatClock } from './format';

/*
 * The HUD's figures (spec §7.6), computed from one engine frame. Pure, so each definition is
 * unit-tested rather than recomputed by the test.
 */

/** Which tracks of a frame's `tracks` are held, by the one holder rule (`heldInto`: any custody link, a handover included). */
function heldOf(tracks: Float32Array, links: Float32Array): Uint8Array {
  const count = Math.floor(tracks.length / TRACK_STRIDE);
  return heldInto(new Uint8Array(count), tracks, count, links);
}

/**
 * The operator picture's custody figure: how many operator tracks are held, by the one holder rule the map and the lists
 * follow (`heldInto`: a custody link reaches them, custody or handover). More than the vehicles declared means duplicate
 * tracks; the count is not clamped to the declared vehicles.
 * The links are the station's in Picture and Truth (`Sim::custody_holders`: each drone it hears whose
 * last heartbeat held a slot it matched); under View as, the claims the viewed drone knows.
 */
export function heldTracks(tracks: Float32Array, links: Float32Array): number {
  return heldOf(tracks, links).reduce((n, h) => n + h, 0);
}

/** The operator tracks no custody link reaches (the same rule, `heldInto`), in identity order. */
export function unheldTracks(tracks: Float32Array, links: Float32Array): TrackId[] {
  const held = heldOf(tracks, links);
  const out: TrackId[] = [];
  held.forEach((h, i) => {
    if (h === 0) out.push({ origin: tracks[i * TRACK_STRIDE + TRACK.origin], seq: tracks[i * TRACK_STRIDE + TRACK.seq] });
  });
  return out;
}

/** The evaluator's figure (Truth lens): vehicles an operator track holds under the custody rule. */
export function evaluatorHeld(vehicles: Float32Array): number {
  let n = 0;
  for (let o = 0; o + VEHICLE_STRIDE <= vehicles.length; o += VEHICLE_STRIDE) if (vehicles[o + VEHICLE.holderOrigin] >= 0) n++;
  return n;
}

/**
 * The evaluator's custody rule in words (spec §6.8): the gate, the rule `CUSTODY_RULE` adds to it and
 * the assignment that pairs a vehicle with one track, from what the engine reports (`viewConfig`),
 * so the view restates none of it.
 */
export function custodyRuleText(c: CustodyView): string {
  const gate = `an operator track has the vehicle's true position inside its ${c.gate_sigma}σ gate`;
  const rule = c.rule;
  const extra =
    rule === 'ThreeSigma'
      ? null
      : 'MaxAge' in rule
        ? `a contributing measurement at most ${rule.MaxAge.max_age_s} s old`
        : `a position standard deviation of at most ${rule.MaxSigma.max_sigma_m} m`;
  return extra === null ? `${gate} and is associated with that vehicle` : `${gate}, ${extra}, and is associated with that vehicle`;
}

/** First 30 s at 10 Hz: while the fleet lifts off and disperses with no tracks yet, 0/N held is not an alarm. */
export const LAUNCH_GRACE_TICKS = 300;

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
 * or in Truth the evaluator's count (`evaluatorHeld`) under the rule the engine reports (`custody`),
 * and says so; the Picture and View-as lenses show the operator's figure. V is the vehicle count the
 * scenario declares: exercise metadata, not something the station senses, and the tooltip says so.
 * Under View as a click also shows the operator picture (`selectNextUnheld`), where the track is drawn.
 */
export function custodyFigure(f: {
  lens: Lens;
  held: number;
  evaluator: number;
  unheld: number;
  declared: number;
  custody: CustodyView;
  launching?: boolean;
}): CustodyFigure {
  const declared = `${f.declared} declared in the exercise (scenario data, not sensed)`;
  if (f.lens === 'truth') {
    return {
      text: `${f.evaluator}/${f.declared} in custody · evaluator`,
      tone: 'truth',
      title: `The evaluator's count, from truth: vehicles held under the custody rule (${custodyRuleText(f.custody)}) · vehicles: ${declared}`,
    };
  }
  const duplicates = f.held > f.declared;
  const launchHold = Boolean(f.launching) && f.held === 0 && f.unheld === 0 && f.declared > 0;
  const action = f.lens === 'view' ? 'show the operator picture and select' : 'select';
  const click = f.unheld > 0 ? ` · click to ${action} the next unheld track` : '';
  return {
    text: duplicates ? `${f.held}/${f.declared} · duplicates` : `${f.held}/${f.declared} held`,
    tone: f.held < f.declared && !launchHold ? 'short' : 'held',
    title:
      `Operator tracks a drone holds in custody: ${f.held}, ${f.unheld} unheld · vehicles: ${declared}` +
      (launchHold ? ' · fleet launching, no tracks confirmed yet' : '') +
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
 * Why the custody figure is short, wherever it is the operator's: Picture and View as (Truth shows
 * the evaluator's count). The operator tracks no drone holds (`unheld`, which a click on the figure
 * cycles through, from View as in the operator picture), and the
 * declared vehicles no operator track stands for (`untracked`). The station cannot tell a
 * duplicate track from a second vehicle, so declared minus tracks is only a floor on the vehicles
 * without a track: the tooltip says "at least", and with as many tracks as vehicles or more no
 * count of untracked vehicles is claimed. Null unless the figure is short.
 */
export function custodyBreakdown(f: { lens: Lens; held: number; unheld: number; declared: number }): CustodyBreakdown | null {
  if (f.lens === 'truth' || f.held >= f.declared) return null;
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
 * The fleet bar's counts from the station's knowledge: each drone it has heard, by its last-heard activity. Classed by
 * `droneState` as the map's symbols and badges are: custody, handing over, searching (patrol included) and idle. A drone
 * the station never heard has no CONTACT row, so it is in no segment.
 */
export function fleetCounts(contact: Float32Array): FleetCounts {
  const c: FleetCounts = { custody: 0, handover: 0, search: 0, idle: 0 };
  for (let o = 0; o + CONTACT_STRIDE <= contact.length; o += CONTACT_STRIDE) c[droneState(contact[o + CONTACT.activity])]++;
  return c;
}

/** The fleet bar's words: drones in custody (handing over included) and searching; the tooltip splits them. */
export function fleetSummary(c: FleetCounts): { text: string; title: string } {
  return {
    text: `${c.custody + c.handover} custody · ${c.search} search`,
    title: `${c.custody} holding · ${c.handover} handing over · ${c.search} searching or on patrol · ${c.idle} idle`,
  };
}

/** Message rate per drone-second over this window of simulated time, s. */
export const RATE_WINDOW_S = 10;

/** One sample of the drones' cumulative message count. */
export interface MessageSample {
  tick: number;
  messages: number;
}

/** Samples kept for the message rate: 200 at the figures' 1 Hz is 200 s of wall time, beyond its 10 s window at 1×. */
export const MAX_MESSAGE_SAMPLES = 200;

/** The message rate's samples, and the count of starts and seeks they follow (`recordMessages`). */
export interface MessageHistory {
  samples: MessageSample[];
  jumps: number;
}

export function newMessageHistory(): MessageHistory {
  return { samples: [], jumps: 0 };
}

/**
 * Record a frame's cumulative message count for the rate, one sample per new tick, so the rate spans
 * only ticks played since the latest start or seek and invents no number across a jump (C7):
 * - a start or seek since the last record (`jumps`, the count of frames that stepped no ticks, has
 *   changed) starts the samples afresh, forward or back;
 * - a seek's preview (the snapshot it starts from, or the tick it has reached as it settles) is never
 *   recorded: nothing was played to reach it.
 * At most `MAX_MESSAGE_SAMPLES` are kept.
 */
export function recordMessages(h: MessageHistory, frame: { tick: number; stats: { droneMessages: number; preview: boolean } }, jumps: number): void {
  if (jumps !== h.jumps) {
    h.samples.length = 0;
    h.jumps = jumps;
  }
  if (frame.stats.preview) return;
  const last = h.samples[h.samples.length - 1];
  if (last && frame.tick <= last.tick) return;
  h.samples.push({ tick: frame.tick, messages: frame.stats.droneMessages });
  if (h.samples.length > MAX_MESSAGE_SAMPLES) h.samples.splice(0, h.samples.length - MAX_MESSAGE_SAMPLES);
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

/**
 * The message rate as the HUD prints it: per drone-second to a tenth, or, until a simulated second
 * has played since the start or the latest seek (`recordMessages` starts the samples afresh at each,
 * forward or back), a dash where the figure goes, as an instrument shows a value not measured yet:
 * a figure across the jump would be invented (C7). The words that stood there instead
 * ("msg/s·drone after 1 s played") read as a broken string (cold visitor #8); the tooltip says when
 * it is measured (`messageRateTitle`).
 */
export function messageRateText(perDrone: number | null): string {
  return `${perDrone === null ? '—' : perDrone.toFixed(1)} msg/s·drone`;
}

/** The message rate's tooltip: what it counts, and while it waits, first, when it is measured. */
export function messageRateTitle(perDrone: number | null): string {
  const what = `messages each drone sends per second, over the last ${RATE_WINDOW_S} simulated seconds played`;
  return perDrone === null
    ? `Measured once 1 s has played since the start or the latest seek: ${what}`
    : `${what[0].toUpperCase()}${what.slice(1)} since the start or the latest seek`;
}

/**
 * Where the playhead stands against the run (design §4.3, F9): at the head, behind it, or at the run's end. The head is
 * the latest tick the timeline has simulated (`horizon`: the worker's, never the look-ahead's), which playback reaches
 * as it plays: behind it the run replays what was recorded, and an input there branches. The run is complete only once
 * the head is at its end too: a seek to the end still simulating is at the head, which moves with it, and Draw stays on
 * until it lands (`runEnded`).
 */
export type TimeState = { kind: 'head' } | { kind: 'replay'; head: number } | { kind: 'complete' };

export function timeState(tick: number, horizon: number, duration: number): TimeState {
  if (tick >= duration && horizon >= duration) return { kind: 'complete' };
  return tick < horizon ? { kind: 'replay', head: horizon } : { kind: 'head' };
}

/** Whether two time states show the same chip. */
export function sameTimeState(a: TimeState, b: TimeState): boolean {
  return a.kind === b.kind && (a.kind !== 'replay' || (b.kind === 'replay' && a.head === b.head));
}

/** What joins `REPLAY` to the head's time in the chip. */
export const HEAD_AT = ' · head ';

/** The chip's words in their parts: the state, in capitals, and in replay the head's time, a clock (`REPLAY`, `T+07:40`). */
export function timeStateWords(s: TimeState, hz: number): { state: string; head: string | null } {
  if (s.kind === 'replay') return { state: 'REPLAY', head: formatClock(s.head, hz) };
  return { state: s.kind === 'complete' ? 'RUN COMPLETE' : 'AT HEAD', head: null };
}

/** The chip's words: `AT HEAD`, `REPLAY · head T+07:40` or `RUN COMPLETE`. */
export function timeStateText(s: TimeState, hz: number): string {
  const w = timeStateWords(s, hz);
  return w.head === null ? w.state : `${w.state}${HEAD_AT}${w.head}`;
}

/**
 * The exercise in the strip (design §4.3, §3.2): `Valley Watch · Valley of Fire, NV`; below 1500 px the scenario alone,
 * the whole kept for the tooltip. The scenario's own name gives the place, after its dash (`Valley Watch — Valley of
 * Fire, NV`); a synthetic world names none. The terrain tile's `name` is not used: for those worlds it is a file slug
 * (`test-ridges`), never a place.
 */
export function exerciseName(scenario: string, compact: boolean): { text: string; title: string } {
  const [name, place] = scenario.split(' — ');
  const full = place === undefined ? name : `${name} · ${place}`;
  return { text: compact ? name : full, title: full };
}
