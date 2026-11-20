import { STALE_S } from '../scene/palette';
import { FRESH_S } from '../scene/trackState';
import type { SkeinState } from '../state/store';
import type { SimEvent, TrackId } from '../transport/types';
import { formatClock } from './format';
import { ageClock } from './labels';
import { gridText, gridTextShort, localText, utmFrameOf } from './mgrs';
import { type Grown, grow, lensName, numberName } from './trackNames';

/*
 * The alert queue (design §4.9; notes §3.2; standards ruling 6): a pure function of the event log, the tick it is read at
 * and the view's configuration. A seek's preview is never an input, so nothing flickers while a seek settles, and a seek,
 * a branch or a restore raises nothing (Review Focus 1). Two layers (C4): `alertLog` turns the log into episodes once,
 * growing with it; `alertsAt` reads them at a tick. ISA-18.2's states: unacknowledged (counted), acknowledged (kept while
 * the condition holds, not counted), returned to normal (CLEARED, kept 60 s); and its practices: an on-delay, one entry
 * per entity and cause, a reopen counter for chattering. Info entries are a log, never counted.
 */

/**
 * Unheld, short or stale this long, s, before the entry opens (F25): ISA's on-delay, one rule for custody and staleness
 * (`arise`; Task 14's ruling). The map shows the condition at once (the stale ink and its dotted tail, as custody's `1 OF
 * 2`); only the alarm waits.
 */
export const ON_DELAY_S = 10;
/** A condition back within this many seconds of clearing reopens its entry, counted (`×2`) and unacknowledged. */
export const REOPEN_S = 30;
/** A cleared or ended entry, or a one-off (a guard, a likely duplicate, the run's end), stays under Active this long, s. */
export const KEEP_S = 60;
/** A lost track's mark stays on the map this long, s, unless acknowledged first (design §4.9). */
export const LOST_MARK_S = 60;
/** Lost tracks whose onsets lie within this many seconds of the first share one red toast (notes §3.2). */
export const TOAST_GROUP_S = 5;
/** The red toast closes after this long, ms (notes §4.1). */
export const TOAST_MS = 8000;

export type AlertLevel = 'alert' | 'attention' | 'info';
export type AlertCause = 'lost' | 'custody' | 'stale' | 'guard' | 'duplicate' | 'complete';

/** Where an entry's Go to takes the view: a track by its station number, a drone, a point, or a box (M2a's groups, S7). */
export type AlertGo =
  | { kind: 'number'; number: number }
  | { kind: 'drone'; id: number }
  | { kind: 'point'; e: number; n: number }
  | { kind: 'box'; e0: number; n0: number; e1: number; n1: number };

/** What an episode's words need. */
export type EpisodeDetail =
  | { kind: 'custody'; changes: { tick: number; held: number; slots: number }[] }
  | { kind: 'stale' }
  | { kind: 'guard' }
  | { kind: 'lost'; last: { e: number; n: number; tick: number }; holder: number | null }
  | { kind: 'duplicate'; of: number; distanceM: number }
  | { kind: 'complete' };

/** One condition of one entity, from the log alone: its spans of holding, reopened within `REOPEN_S`, until its number ends. */
export interface Episode {
  /** Stable across seeks: its cause, its number (or drone) and the tick it began. */
  key: string;
  /** Its first annunciation's acknowledgment key, `key@onset` (`ackKey`), made once: the map's lost marks read it every frame. */
  firstAck: string;
  cause: AlertCause;
  level: AlertLevel;
  /** The station number it names; 0 for a guard and the run's end. */
  number: number;
  /**
   * The identity the event that began it carried. View as names it by the identity its number has at the tick read
   * (`AlertLog.identity`), this one failing that. Null for a guard and the run's end.
   */
  track: TrackId | null;
  /** The drone a guard names; 0 otherwise. */
  drone: number;
  /** When the condition began. */
  start: number;
  /** When it became an entry: `start` and the on-delay for custody and staleness, else `start`. */
  onset: number;
  /** Its spans: [on, off], `off` null while it holds. The first opens at `start`; each later one is a reopen. */
  spans: [number, number | null][];
  /** The ticks it fell from short to unheld while it was an entry: re-annunciated (C5). */
  worse: number[];
  /** When its number ended (a drop, or a merge that retired it); null while it lives. */
  ended: number | null;
  /** Never an entry: it cleared or ended before its onset. */
  void: boolean;
  detail: EpisodeDetail;
}

/** The log as episodes, grown with it: what `alertsAt` and the map's helpers read. */
export interface AlertLog {
  hz: number;
  episodes: Episode[];
  /** Each number's episodes, in order. */
  byNumber: Map<number, Episode[]>;
  /** The lost entries, in onset order: the map's marks and the toasts read them. */
  lost: Episode[];
  /** The open episode of each cause and number (`custody:39`), while it holds. */
  open: Map<string, Episode>;
  /** Each number's latest custodian, from the `Custody` events: a lost entry's words. */
  holder: Map<number, number>;
  /**
   * Each identity's station number (`12.3`), from the events that give one (`TrackConfirmed`, `TrackRenamed`), as
   * `numberIndex` reads them: the number a rename leaves its survivor without ends there (Task 1 review n-1).
   */
  ids: Map<string, number>;
  /**
   * Each number's identities, each with the tick it began holding the number, from every event that names both: how View
   * as names an entry at the tick read, the survivor after a rename (review m-9), as the timeline, the card and the map do.
   */
  identity: Map<number, [number, TrackId][]>;
}

type Begin = Pick<Episode, 'cause' | 'level' | 'number' | 'track' | 'drone' | 'start' | 'onset' | 'detail'>;
type CustodyDetail = Extract<EpisodeDetail, { kind: 'custody' }>;

function newLog(hz: number): AlertLog {
  return { hz, episodes: [], byNumber: new Map(), lost: [], open: new Map(), holder: new Map(), ids: new Map(), identity: new Map() };
}

/** An event at `tick` names identity `track` as number `number`'s: it holds the number from there, if it did not already. */
function holds(log: AlertLog, number: number, track: TrackId, tick: number): void {
  if (number <= 0) return;
  const list = log.identity.get(number);
  const last = list?.[list.length - 1][1];
  if (last && last.origin === track.origin && last.seq === track.seq) return;
  if (list) list.push([tick, track]);
  else log.identity.set(number, [[tick, track]]);
}

/** The identity holding number `number` at `tick`, by the events that name them; null before the first. Allocates nothing. */
function identityAt(log: AlertLog, number: number, tick: number): TrackId | null {
  const list = log.identity.get(number);
  for (let i = (list?.length ?? 0) - 1; i >= 0; i--) if (list![i][0] <= tick) return list![i][1];
  return null;
}

const idKey = (id: TrackId) => `${id.origin}.${id.seq}`;

/** Start an episode; a one-off (a guard, a drop) holds no span open. */
function begin(log: AlertLog, b: Begin, oneOff: boolean): Episode {
  const key = `${b.cause}:${b.number || b.drone}:${b.start}`;
  const ep: Episode = { ...b, key, firstAck: `${key}@${b.onset}`, spans: [[b.start, oneOff ? b.start : null]], worse: [], ended: null, void: false };
  log.episodes.push(ep);
  if (ep.number > 0) {
    const list = log.byNumber.get(ep.number);
    if (list) list.push(ep);
    else log.byNumber.set(ep.number, [ep]);
  }
  if (!oneOff) log.open.set(`${ep.cause}:${ep.number}`, ep);
  return ep;
}

/**
 * Clear the open episode `slot` (`custody:39`) at `tick`. One cleared on or before its onset was never an entry: a span is
 * half-open, `[on, off)`, so a condition gone on the onset tick never held there (review m-1).
 */
function clear(log: AlertLog, slot: string, tick: number): Episode | undefined {
  const ep = log.open.get(slot);
  if (!ep) return undefined;
  ep.spans[ep.spans.length - 1][1] = tick;
  if (tick <= ep.onset) ep.void = true;
  log.open.delete(slot);
  return ep;
}

/** Number `number`'s latest episode of `cause`, if it was an entry, its number lives, and it cleared within `REOPEN_S` of `tick`. */
function reopenable(log: AlertLog, cause: AlertCause, number: number, tick: number): Episode | null {
  const list = log.byNumber.get(number) ?? [];
  for (let i = list.length - 1; i >= 0; i--) {
    const ep = list[i];
    if (ep.cause !== cause) continue;
    const off = ep.spans[ep.spans.length - 1][1];
    return !ep.void && ep.ended === null && off !== null && tick - off <= Math.round(REOPEN_S * log.hz) ? ep : null;
  }
  return null;
}

/** Reopen `ep` at `tick`, holding again. */
function reopen(log: AlertLog, ep: Episode, tick: number): void {
  ep.spans.push([tick, null]);
  log.open.set(`${ep.cause}:${ep.number}`, ep);
}

/**
 * Number `number`'s condition `cause` arose at `tick`, no episode of it open: the one on-delay rule for custody (short of
 * its slots) and staleness (F25; ISA-18.2's on-delay; Task 14's ruling). Back within `REOPEN_S` of its last entry's
 * clearing, it reopens that entry at once, counted and unacknowledged; else it begins an episode that becomes an entry
 * `ON_DELAY_S` on if it holds that long (`clear` voids one gone by then, and a voided one is nothing to reopen). Returns
 * the episode it holds in; `detail` is a new episode's.
 */
function arise(log: AlertLog, cause: 'custody' | 'stale', number: number, track: TrackId, tick: number, detail: EpisodeDetail): Episode {
  const again = reopenable(log, cause, number, tick);
  if (again) {
    reopen(log, again, tick);
    return again;
  }
  const onset = tick + Math.round(ON_DELAY_S * log.hz);
  return begin(log, { cause, level: 'attention', number, track, drone: 0, start: tick, onset, detail }, false);
}

/** Number `number` ended at `tick` (a drop, or a merge that retired it): its open episodes close there, ended. */
function end(log: AlertLog, number: number, tick: number): void {
  for (const cause of ['custody', 'stale'] as const) {
    const ep = clear(log, `${cause}:${number}`, tick);
    if (ep) ep.ended = tick;
  }
}

/** Follow one event (`grow`'s step): the log is in tick order. */
function add(log: AlertLog, { tick, kind }: SimEvent): void {
  if ('Custody' in kind) {
    const { number, drone, track } = kind.Custody;
    if (number !== null) {
      log.holder.set(number, drone);
      holds(log, number, track, tick);
    }
  } else if ('TrackConfirmed' in kind) {
    log.ids.set(idKey(kind.TrackConfirmed.track), kind.TrackConfirmed.number);
    holds(log, kind.TrackConfirmed.number, kind.TrackConfirmed.track, tick);
  } else if ('CustodyShort' in kind) {
    const { number, held, slots, track } = kind.CustodyShort;
    holds(log, number, track, tick);
    const change = { tick, held, slots };
    const open = log.open.get(`custody:${number}`);
    if (open) {
      // Already below its slots: new words, and a fall from short to unheld after the onset re-annunciates (C5). One on the
      // onset tick, or inside the on-delay, opens the entry unheld: its first annunciation (review m-1, m-4).
      const d = open.detail as CustodyDetail;
      if (held === 0 && d.changes[d.changes.length - 1].held > 0 && tick > open.onset) open.worse.push(tick);
      d.changes.push(change);
      return;
    }
    (arise(log, 'custody', number, track, tick, { kind: 'custody', changes: [] }).detail as CustodyDetail).changes.push(change);
  } else if ('CustodyMet' in kind) {
    holds(log, kind.CustodyMet.number, kind.CustodyMet.track, tick);
    clear(log, `custody:${kind.CustodyMet.number}`, tick);
  } else if ('TrackStale' in kind) {
    const { number, track } = kind.TrackStale;
    holds(log, number, track, tick);
    arise(log, 'stale', number, track, tick, { kind: 'stale' });
  } else if ('TrackFresh' in kind) {
    holds(log, kind.TrackFresh.number, kind.TrackFresh.track, tick);
    clear(log, `stale:${kind.TrackFresh.number}`, tick);
  } else if ('ClearanceGuard' in kind) {
    begin(log, { cause: 'guard', level: 'attention', number: 0, track: null, drone: kind.ClearanceGuard.drone, start: tick, onset: tick, detail: { kind: 'guard' } }, true);
  } else if ('TrackDropped' in kind) {
    const { number, track, last_measured: last, neighbor } = kind.TrackDropped;
    holds(log, number, track, tick);
    end(log, number, tick);
    log.ids.delete(idKey(track));
    const base = { number, track, drone: 0, start: tick, onset: tick };
    if (neighbor === null) log.lost.push(begin(log, { ...base, cause: 'lost', level: 'alert', detail: { kind: 'lost', last, holder: log.holder.get(number) ?? null } }, true));
    else begin(log, { ...base, cause: 'duplicate', level: 'info', detail: { kind: 'duplicate', of: neighbor.number, distanceM: neighbor.distance_m } }, true);
  } else if ('TrackRenamed' in kind) {
    const { old, new: survivor, number, retired } = kind.TrackRenamed;
    if (retired !== null) end(log, retired, tick);
    // A rename then a drop in one step (Task 1 review n-1): the engine logs the rename alone, its survivor numbered 0, and
    // no `TrackDropped`. The number the old identity held ends here all the same, as does any number its survivor lacks.
    const was = log.ids.get(idKey(old));
    if (was !== undefined && was !== number && was !== retired) end(log, was, tick);
    log.ids.delete(idKey(old));
    if (number > 0) {
      log.ids.set(idKey(survivor), number);
      holds(log, number, survivor, tick);
    }
  }
}

const cache: Grown<AlertLog> = { events: null, n: 0, value: newLog(10) };

/** The log as episodes (C4), grown as the log grows; a replaced log (a branch, a session) or another rate is read afresh. */
export function alertLog(events: SimEvent[], hz: number): AlertLog {
  if (cache.value.hz !== hz) cache.events = null;
  return grow(cache, events, () => newLog(hz), add);
}

/** An entry from outside the log (M2a's comms rows, S7), read at the same tick from the landed frame. */
export interface ExternalEntry {
  key: string;
  level: AlertLevel;
  onset: number;
  name: string;
  message: string;
  go: AlertGo | null;
  /** Its condition holds now (an attention row while its group is silent); false for a one-off. */
  holding: boolean;
  /** Transition time for a condition that returned to normal; one-off entries omit it. */
  cleared?: number;
}

export interface AlertEntry {
  key: string;
  /**
   * What an acknowledgment names: one annunciation, `key@annunciated` (`stale:13:4463@4563`: stale from 4,463, an entry
   * from 4,563), so a reopened or re-annunciated entry is unacknowledged again (ISA-18.2), and an acknowledgment carries
   * its own tick for a branch's rule (`ackAlert`, `ackTick`).
   */
  ackKey: string;
  /**
   * The tick of the annunciation its state shows and `ackKey` names: its onset, or its latest reopen or fall to unheld by the
   * tick read.
   */
  annunciated: number;
  level: AlertLevel;
  cause: AlertCause | 'external';
  /** When it became an entry: its time, which a click seeks to. */
  onset: number;
  name: string;
  message: string;
  go: AlertGo | null;
  /** Holding and unacknowledged, holding and acknowledged, returned to normal, or ended with its number. */
  state: 'active' | 'acknowledged' | 'cleared' | 'ended';
  /** When it cleared or ended; null while it holds. */
  at: number | null;
  /** How often it opened by the tick read: reopens and falls to unheld (`×2`). */
  count: number;
  /** In the badge: attention or alert, holding, unacknowledged. */
  counted: boolean;
  /**
   * A lost entry's facts as its row shows them (C7; Task 7 review m-5): the last measured position in the operator's
   * coordinates, the time it was measured and the last custodian (null for none), in the row's 246 px where the whole
   * message, its tooltip and its words for a screen reader, does not fit. Null for every other entry: its message shows.
   */
  lost: { place: string; measured: string; holder: string | null } | null;
}

export interface AlertView {
  /** Holding entries, and those cleared, ended or one-off within `KEEP_S`; newest first. */
  active: AlertEntry[];
  /** The rest, newest first. */
  earlier: AlertEntry[];
  /** The worst level among the counted entries: the bell's ink; null for none. */
  worst: AlertLevel | null;
  /** The counted entries: the bell's number. */
  count: number;
}

export interface AlertInput {
  log: AlertLog;
  /** The tick it is read at: the landed tick for the queue (notes §3.2), never a preview's. */
  tick: number;
  /** The run's last tick, where the run-complete entry opens. */
  duration: number;
  acks: ReadonlyMap<string, number>;
  /** A position in the operator's coordinates (`gridText` or `localText`). */
  place: (e: number, n: number) => string;
  /**
   * The same position in a row's room (`gridTextShort`): a lost row's facts (C7), with both hemispheres whole in latitude
   * and longitude (Task 8 review m-3). `place` when left out.
   */
  short?: (e: number, n: number) => string;
  extra?: readonly ExternalEntry[];
  /**
   * Under View as: tracks named by the identity their events carry (`ownName`), never by station number, and a likely
   * duplicate's second track by none (the Lenses constraint). The entries, their states and the count are the same.
   */
  own?: boolean;
}

const ONE_OFF: ReadonlySet<AlertCause> = new Set<AlertCause>(['guard', 'duplicate', 'complete']);

/**
 * Every tick episode `ep` annunciated, in order: its onset, each reopen and each fall from short to unheld (C5), all at or
 * after the onset (a reopen follows a clearing after it; a fall needs a tick past it). The one rule for the queue, whose
 * count (`×2`) and acknowledgment key (the latest, `ackKey`) read it at a tick, and for ISA-18.2's alert count, which counts
 * each (notes §3.3; `alertCount.test.ts`).
 */
export function annunciations(ep: Episode): number[] {
  return [ep.onset, ...ep.spans.slice(1).map((s) => s[0]), ...ep.worse].sort((a, b) => a - b);
}

function completeEpisode(duration: number): Episode {
  const key = `complete:0:${duration}`;
  return { key, firstAck: `${key}@${duration}`, cause: 'complete', level: 'info', number: 0, track: null, drone: 0, start: duration, onset: duration, spans: [[duration, duration]], worse: [], ended: null, void: false, detail: { kind: 'complete' } };
}

/**
 * An entry's name at `tick`: its track as the lens names it (`lensName`: by station number, under View as by the identity
 * its number has then, the survivor after a rename); a guard's drone; the run.
 */
function nameOf(log: AlertLog, ep: Episode, own: boolean, tick: number): string {
  // A track's entry: the identity its number has at `tick`, else the one the event that began it named. A guard's and the
  // run's name no track.
  if (ep.track !== null) return lensName(own)(identityAt(log, ep.number, tick) ?? ep.track, ep.number);
  return ep.drone > 0 ? `D${ep.drone}` : 'Run';
}

function goOf(ep: Episode): AlertGo | null {
  const d = ep.detail;
  if (d.kind === 'lost') return { kind: 'point', e: d.last.e, n: d.last.n };
  if (d.kind === 'duplicate') return { kind: 'number', number: d.of };
  if (d.kind === 'guard') return { kind: 'drone', id: ep.drone };
  if (d.kind === 'complete') return null;
  return { kind: 'number', number: ep.number };
}

/**
 * A custody episode's current state by `until` (when it cleared or ended, else the tick read), and when that state began:
 * back through the changes of its span then while it stayed unheld, or stayed short (C5). The one duration rule (D8): the
 * entry's words (`unheld for 0:12`) and the Tracks list's row (`unheld 0:12`) both count from it. Null for any other cause.
 */
export function custodySince(ep: Episode, until: number): { since: number; held: number; slots: number } | null {
  const d = ep.detail;
  if (d.kind !== 'custody') return null;
  const changes = d.changes;
  let spanOn = ep.spans[0][0];
  for (const [on] of ep.spans) if (on <= until) spanOn = on;
  let i = changes.length - 1;
  while (i > 0 && changes[i].tick > until) i--;
  const now = changes[i];
  let since = now.tick;
  for (let j = i - 1; j >= 0 && changes[j].tick >= spanOn && (changes[j].held === 0) === (now.held === 0); j--) since = changes[j].tick;
  return { since, held: now.held, slots: now.slots };
}

/** The entry's second line (notes §4.1): what holds, and for how long by `until` (when it cleared or ended, else `tick`). */
function messageOf(ep: Episode, tick: number, until: number, hz: number, place: AlertInput['place'], own: boolean): string {
  const d = ep.detail;
  switch (d.kind) {
    case 'custody': {
      const { since, held, slots } = custodySince(ep, until)!;
      const span = ageClock((until - since) / hz);
      return held === 0 ? `unheld for ${span}` : `held by ${held} of ${slots} for ${span}`;
    }
    case 'stale': {
      const spanOn = ep.spans.filter(([on]) => on <= tick).at(-1)![0];
      return `not measured for ${ageClock(FRESH_S + (until - spanOn) / hz)}`;
    }
    case 'guard':
      return 'terrain clearance guard intervened';
    case 'lost':
      return `lost: no measurement for ${STALE_S} s · last measured ${place(d.last.e, d.last.n)} at ${formatClock(d.last.tick, hz)}${d.holder === null ? '' : ` · last held by D${d.holder}`}`;
    case 'duplicate':
      // The neighbor is known by its number alone: under View as no second track is named.
      return `dropped: likely duplicate of ${own ? 'another track' : numberName(d.of)}, ${Math.round(d.distanceM)} m away`;
    case 'complete':
      return 'the run is complete';
  }
}

/** The queue at `input.tick` (notes §3.2): every entry by then, its state, and the badge. Allocates; read at `FIGURE_HZ`. */
export function alertsAt(input: AlertInput): AlertView {
  const { log, tick, acks } = input;
  const own = input.own === true;
  const hz = log.hz;
  const keep = Math.round(KEEP_S * hz);
  const rows: { entry: AlertEntry; active: boolean }[] = [];
  const episodes = tick >= input.duration ? [...log.episodes, completeEpisode(input.duration)] : log.episodes;
  for (const ep of episodes) {
    if (ep.void || ep.onset > tick) continue;
    const spans = ep.spans.filter(([on]) => on <= tick);
    // Its annunciations by the tick read: how often it opened, and the one it shows, the latest (its onset, or its latest
    // reopen or fall to unheld).
    const told = annunciations(ep).filter((t) => t <= tick);
    const count = told.length;
    const annunciated = told[told.length - 1];
    const ackKey = `${ep.key}@${annunciated}`;
    const acked = acks.has(ackKey);
    let holding: boolean;
    let at: number | null = null;
    let ended = false;
    if (ep.cause === 'lost') {
      // A lost track holds until it is acknowledged (notes §3.2), then moves to Earlier.
      holding = !acked;
    } else if (ONE_OFF.has(ep.cause)) {
      holding = tick - ep.onset < keep;
      at = holding ? null : ep.onset + keep;
    } else {
      const off = spans[spans.length - 1][1];
      const endAt = ep.ended !== null && ep.ended <= tick ? ep.ended : null;
      at = endAt ?? (off !== null && off <= tick ? off : null);
      ended = endAt !== null;
      holding = at === null;
    }
    const active = holding || (!ONE_OFF.has(ep.cause) && ep.cause !== 'lost' && tick - at! < keep);
    const state = holding ? (acked ? 'acknowledged' : 'active') : ep.cause === 'lost' ? 'acknowledged' : ended ? 'ended' : 'cleared';
    const d = ep.detail;
    const lost = d.kind === 'lost' ? { place: (input.short ?? input.place)(d.last.e, d.last.n), measured: formatClock(d.last.tick, hz), holder: d.holder === null ? null : `D${d.holder}` } : null;
    const entry: AlertEntry = { key: ep.key, ackKey, annunciated, level: ep.level, cause: ep.cause, onset: ep.onset, name: nameOf(log, ep, own, tick), message: messageOf(ep, tick, at ?? tick, hz, input.place, own), go: goOf(ep), state, at, count, counted: holding && !acked && ep.level !== 'info', lost };
    rows.push({ entry, active });
  }
  for (const x of input.extra ?? []) {
    // Its annunciation is its onset: a new one comes from outside the log with its own key.
    const ackKey = `${x.key}@${x.onset}`;
    const acked = acks.has(ackKey);
    const holding = x.cleared === undefined ? x.holding || tick - x.onset < keep : false;
    const entry: AlertEntry = { ...x, ackKey, annunciated: x.onset, cause: 'external', state: holding ? (acked ? 'acknowledged' : 'active') : 'cleared', at: x.cleared ?? null, count: 1, counted: x.holding && !acked && x.level !== 'info', lost: null };
    rows.push({ entry, active: holding || (x.cleared !== undefined && tick - x.cleared < keep) });
  }
  const newest = (a: AlertEntry, b: AlertEntry) => b.onset - a.onset || a.key.localeCompare(b.key);
  const active = rows.filter((r) => r.active).map((r) => r.entry).sort(newest);
  const earlier = rows.filter((r) => !r.active).map((r) => r.entry).sort(newest);
  const counted = active.filter((e) => e.counted);
  return { active, earlier, worst: counted.some((e) => e.level === 'alert') ? 'alert' : counted.length > 0 ? 'attention' : null, count: counted.length };
}

/**
 * The tick an acknowledgment key names (`AlertEntry.ackKey`, `key@annunciated`), which the store keeps for a branch's rule
 * (`resetEvents`): the unsigned decimal integer after its last `@`, so a key from outside the log may hold `@` itself (S7).
 * A key that names none (no `@`, or anything else after it: empty, a space, a sign, hex, an exponent, a fraction) reads as
 * never annunciated before any branch, so the next branch drops it rather than carry it into another future.
 */
export function ackTick(ackKey: string): number {
  const at = ackKey.lastIndexOf('@');
  const digits = at < 0 ? '' : ackKey.slice(at + 1);
  return /^\d+$/.test(digits) ? Number(digits) : Infinity;
}

/** Whether a span of `ep` covers `tick` while its number lives. Allocates nothing. */
function covers(ep: Episode, tick: number): boolean {
  if (ep.ended !== null && ep.ended <= tick) return false;
  for (let i = ep.spans.length - 1; i >= 0; i--) {
    const s = ep.spans[i];
    if (s[0] <= tick && (s[1] === null || s[1] > tick)) return true;
  }
  return false;
}

/** Number `number`'s custody episode holding at `tick`, an entry yet or not (the list's `unheld 0:05`); null for none. */
export function custodyAt(log: AlertLog, number: number, tick: number): Episode | null {
  const list = log.byNumber.get(number);
  for (let i = (list?.length ?? 0) - 1; i >= 0; i--) if (list![i].cause === 'custody' && covers(list![i], tick)) return list![i];
  return null;
}

/** Whether number `number`'s custody entry is open at `tick` (F44's short mark from 10 s; C5). Allocates nothing. */
export function custodyOpenAt(log: AlertLog, number: number, tick: number): boolean {
  const ep = custodyAt(log, number, tick);
  return ep !== null && !ep.void && ep.onset <= tick;
}

/**
 * Calls `put` for each lost mark at `tick` (ruling 4), newest first: a lost entry from its onset for `LOST_MARK_S`, until
 * acknowledged, at most `max` of them (the writer reserves `MAX_LOST_MARKS`, so the selection's and the hover's rings drawn
 * after them always fit). Returns how many more were due, the older ones past `max`: counted, never dropped unseen (Task 8
 * review m-4). Allocates nothing.
 */
export function forEachLostMark(log: AlertLog, tick: number, acks: ReadonlyMap<string, number>, max: number, put: (ep: Episode) => void): number {
  const span = Math.round(LOST_MARK_S * log.hz);
  let n = 0;
  let over = 0;
  for (let i = log.lost.length - 1; i >= 0; i--) {
    const ep = log.lost[i];
    if (ep.onset > tick) continue;
    if (tick - ep.onset >= span) break;
    if (acks.has(ep.firstAck)) continue;
    if (n < max) {
      put(ep);
      n++;
    } else over++;
  }
  return over;
}

/** The lost entries playback crossed from `from` to `to` (from < onset ≤ to): what a red toast names (notes §3.2). */
export function lostCrossed(log: AlertLog, from: number, to: number): Episode[] {
  return log.lost.filter((ep) => ep.onset > from && ep.onset <= to);
}

/** The unacknowledged lost entries at `tick`: the Tracks list's lost rows (design §4.8). */
export function lostRows(log: AlertLog, tick: number, acks: ReadonlyMap<string, number>): Episode[] {
  return log.lost.filter((ep) => ep.onset <= tick && !acks.has(ep.firstAck));
}

let memo: { key: unknown[]; view: AlertView } | null = null;
/** No entries from outside the log: one array, so a caller without M2a's `extra` keeps the memo's identity check true. */
const NO_EXTRA: readonly ExternalEntry[] = [];

/**
 * The queue now: `alertsAt` at the landed tick (notes §3.2), in the operator's coordinates, memoized on what it reads, so
 * the bell, the rail and the panel share one reading per change. Never a store value: derived alert state stays out of it.
 * The operator's queue in every lens; under View as it names tracks by identity (`own`, the Lenses constraint).
 */
export function alertsNow(s: Pick<SkeinState, 'events' | 'landed' | 'acks' | 'coordFormat' | 'session' | 'lens'>, extra: readonly ExternalEntry[] = NO_EXTRA): AlertView {
  const key = [s.events, s.landed, s.acks, s.coordFormat, s.session, s.lens, extra];
  if (memo && memo.key.every((k, i) => k === key[i])) return memo.view;
  const session = s.session;
  const frame = session ? utmFrameOf(session.terrain.header) : null;
  const place = (e: number, n: number) => (frame ? gridText(e, n, frame, s.coordFormat) : localText(e, n));
  const short = (e: number, n: number) => (frame ? gridTextShort(e, n, frame, s.coordFormat) : localText(e, n));
  const view = session
    ? alertsAt({ log: alertLog(s.events, session.tickHz), tick: s.landed ?? 0, duration: session.durationTicks, acks: s.acks, place, short, extra, own: s.lens === 'view' })
    : { active: [], earlier: [], worst: null, count: 0 };
  memo = { key, view };
  return view;
}
