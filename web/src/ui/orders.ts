import { boxOf } from '../scene/flight';
import type { SkeinState } from '../state/store';
import type { OperatorInput, RecordedInput, SimEvent, TrackId } from '../transport/types';
import type { AlertGo } from './alerts';
import { formatClock } from './format';
import { sameInput } from './intent';
import { priorityLabel } from './priority';
import { refusalText } from './refusal';
import { receiptText } from './timelineMath';
import { type NumberIndex, lensName, numberIndex } from './trackNames';

/*
 * The orders log (design §4.10, F30; C12): one card per operator input sent this session, or carried in the session's
 * replayed input log, from the store's record joined to the event log at the tick shown. Pure. Each order the station made
 * an intent version for says who holds it (heal console design, item 4: `received by 4 of 6`). M3 adds acceptance and
 * drafts.
 */

/** An operator input sent this session and what became of it (the store's `orders`). */
export interface OrderRecord {
  /** Its pending entry's id (`pendingSeq`), which no session resets. */
  id: number;
  input: OperatorInput;
  /** The tick shown when it was sent. */
  sent: number;
  /** The tick the worker scheduled it for; null until then, and for a refusal. */
  tick: number | null;
  /** The engine's reason for refusing it, as it gave it (the card words it with `refusalText`, in the lens's names), or null. */
  refused: string | null;
}

export type OrderState = 'sent' | 'at-station' | 'refused' | 'ended';
/** Each state's chip (design §4.10, F30). */
export const ORDER_CHIP: Readonly<Record<OrderState, string>> = { sent: 'SENT', 'at-station': 'AT STATION', refused: 'REFUSED', ended: 'ENDED' };

export interface OrderCard {
  id: number;
  title: string;
  state: OrderState;
  /** The states before the current one and when, in muted words beside the chip. */
  past: string;
  /** The refusal's words, what ended it, or the merge its high priority followed into a survivor; null otherwise. */
  detail: string | null;
  /**
   * Who holds it at the tick shown, as the station knows from heartbeats (`receiptAt`, `receiptText`): `received by 4 of 6`,
   * `received by all 6`. Null before the station applies it, for a refusal, and for an input the station made no intent
   * version for (a patrol area, or one that changed nothing).
   */
  receipt: string | null;
  /** Sent after the tick shown (after a seek back): muted, `AHEAD`. */
  ahead: boolean;
  go: AlertGo | null;
  /** What its Go to goes to, as the lens names it (its name and tooltip): the area, or the track its high priority is on now. */
  target: string;
}

/** Where a high-priority order's flag is by the tick shown: on which number, the merge it followed, and what ended it. */
interface HighPriority {
  number: number;
  /** The identity it is on now, followed through renames and merges (the name under View as). */
  id: TrackId;
  /** The last merge it followed into a survivor, in the lens's names; null for none. */
  merged: string | null;
  end: { at: number; why: string } | null;
}

/**
 * High priority set on number `number` (identity `track`) by the log's event `from`, as of `tick` (design §4.10), as the
 * engine carries it (`follow_picture`): it follows its track through renames, and through a merge into the survivor's number
 * (a merge keeps the smaller number and retires the other, the ledger's rule), and ends when that track's high priority is
 * cleared or the track drops. In one tick the station applies its inputs first and its picture changes after, so the log is
 * read from the event after `from`, in its order. The survivor is named as the lens names it (`lensName`: by number, or
 * under View as, `own`, by its identity).
 */
function highOf(events: SimEvent[], index: NumberIndex, number: number, track: TrackId, from: number, tick: number, hz: number, own: boolean): HighPriority {
  let [n, id] = [number, track];
  let merged: string | null = null;
  for (let j = from + 1; j < events.length && events[j].tick <= tick; j++) {
    const { tick: at, kind: k } = events[j];
    if ('TrackRenamed' in k) {
      const r = k.TrackRenamed;
      if (r.retired === n) {
        [n, id] = [r.number, r.new];
        merged = `its track merged into ${lensName(own)(id, n)} at ${formatClock(at, hz)}`;
      } else if (r.old.origin === id.origin && r.old.seq === id.seq) id = r.new;
    } else if ('TrackDropped' in k && k.TrackDropped.number === n) {
      return { number: n, id, merged, end: { at, why: `its track dropped at ${formatClock(at, hz)}` } };
    } else if ('OperatorInput' in k && 'SetTrackPriority' in k.OperatorInput && !k.OperatorInput.SetTrackPriority.high && index.at(k.OperatorInput.SetTrackPriority.track, at) === n) {
      return { number: n, id, merged, end: { at, why: `high priority cleared at ${formatClock(at, hz)}` } };
    }
  }
  return { number: n, id, merged, end: null };
}

/**
 * Whether the log's input `input`, applied at `tick`, is order `o`'s: scheduled for that tick, with its own content (the
 * engine applies an input at the tick it was scheduled for, `sim.rs`). A refusal was never scheduled. The one rule: a card
 * reads its AT STATION by it, and a jump to an area input finds its card by it (`orderOf`).
 */
function appliedAs(o: OrderRecord, input: OperatorInput, tick: number): boolean {
  return o.tick === tick && sameInput(input, o.input);
}

/** The order this session sent whose input the log applied at `tick` (C16: a jump to it shows its card), by its id, or null. */
export function orderOf(orders: readonly OrderRecord[], input: OperatorInput, tick: number): number | null {
  return orders.find((o) => appliedAs(o, input, tick))?.id ?? null;
}

/**
 * The receipt at `tick` of the intent version the station made on the tick it applied an order, `appliedAt` (heal console
 * design, item 4): the log's newest `IntentReceipt` of that version at or before `tick`. The engine logs a version's first
 * receipt on the tick the station makes it, and one more each time its count moves, so the version an order made is the one
 * whose first receipt in the log is at `appliedAt`; an input that made none there has no receipt, null. Station knowledge:
 * the count is `Sim::receipt`'s, from heartbeats.
 */
export function receiptAt(events: readonly SimEvent[], appliedAt: number, tick: number): { version: number; received: number; fleet: number } | null {
  const seen = new Set<number>();
  let made: number | null = null;
  let latest: { version: number; received: number; fleet: number } | null = null;
  for (const e of events) {
    if (e.tick > tick) break;
    if (!('IntentReceipt' in e.kind)) continue;
    const r = e.kind.IntentReceipt;
    if (!seen.has(r.version)) {
      seen.add(r.version);
      if (e.tick === appliedAt) made = r.version;
    }
    if (r.version === made) latest = r;
  }
  return latest;
}

/**
 * The orders a session starts with (heal console design, the tour): each operator input of its replayed log (`?inputs=`), as
 * an order sent the tick before the one it is scheduled for, the gap a live order has. Before then its card reads `AHEAD`,
 * as an order ahead of the tick shown does. Exercise entries are no orders. Ids follow `after`, the store's `pendingSeq`.
 */
export function replayedOrders(log: readonly RecordedInput[], after: number): OrderRecord[] {
  return log.flatMap((r) => ('input' in r ? [r] : [])).map((r, i) => ({ id: after + i + 1, input: r.input, sent: r.tick - 1, tick: r.tick, refused: null }));
}

/** What a card still SENT says beside its chip while paused (Task 12d B2): nothing reaches the station until play. */
export const APPLIES_ON_PLAY = 'applies on play';

function cardOf(o: OrderRecord, events: SimEvent[], index: NumberIndex, tick: number, hz: number, own: boolean, paused: boolean): OrderCard {
  const i = o.input;
  // Applied (`appliedAs`) by the tick shown: after a seek back it waits again.
  const at = o.tick === null ? -1 : events.findIndex((e) => 'OperatorInput' in e.kind && appliedAs(o, e.kind.OperatorInput, e.tick));
  const appliedAt = at >= 0 && events[at].tick <= tick ? events[at].tick : null;
  let title = 'Patrol area';
  let go: AlertGo | null = null;
  let high: HighPriority | null = null;
  // The track an input names, as the lens names it: the refusal's words take it too.
  let name: string | undefined;
  if ('AddWatchArea' in i) {
    const a = i.AddWatchArea;
    title = `Watch area · ${a.name} · ${priorityLabel(a.priority)}`;
    go = boxOf(a.polygon);
  } else if ('SetTrackPriority' in i) {
    const { track, high: set } = i.SetTrackPriority;
    const number = index.at(track, o.tick ?? o.sent);
    name = lensName(own)(track, number);
    title = `${set ? 'High priority' : 'Clear high priority'} · ${name}`;
    if (set && number !== null && appliedAt !== null) high = highOf(events, index, number, track, at, tick, hz, own);
    // Its Go to: the track its high priority is on now, a merge's survivor included.
    const goes = high?.number ?? number;
    go = goes === null ? null : { kind: 'number', number: goes };
  }
  // What the Go to goes to, as the lens names it: the track its high priority is on now, else the track or area it names.
  const target = high !== null ? lensName(own)(high.id, high.number) : (name ?? title);
  const end = high?.end ?? null;
  const state: OrderState = o.refused !== null ? 'refused' : end !== null ? 'ended' : appliedAt !== null ? 'at-station' : 'sent';
  const ahead = o.sent > tick;
  // Still on its way and paused, it applies when played; an order ahead of the tick shown is not on its way here.
  const waiting = state === 'sent' && !ahead && paused ? APPLIES_ON_PLAY : '';
  const past = [state !== 'sent' ? `sent ${formatClock(o.sent, hz)}` : waiting, state === 'ended' ? `at station ${formatClock(appliedAt!, hz)}` : ''].filter((x) => x !== '').join(' · ');
  const detail = o.refused !== null ? refusalText(o.refused, name) : (end?.why ?? high?.merged ?? null);
  // A patrol area goes out under its own sequence, which no heartbeat reports (`station.rs`), so the station holds no receipt
  // for it, even on a tick where another input made a version. An input that changed nothing on such a tick is not told
  // apart here and reads that version's receipt: the log does not say which inputs made a version.
  const held = appliedAt === null || 'SetPatrolArea' in i ? null : receiptAt(events, appliedAt, tick);
  return { id: o.id, title, state, past, detail, receipt: held === null ? null : receiptText(held), ahead, go, target };
}

/**
 * The Orders panel's cards at `tick`, newest first (design §4.10). Under View as (`own`) every track is named by its
 * identity, never by station number (the Lenses constraint); the cards and their states are the same. While `paused`, a
 * card still SENT says it applies on play (`APPLIES_ON_PLAY`) in its muted words beside the chip.
 */
export function orderCards(orders: readonly OrderRecord[], events: SimEvent[], tick: number, hz: number, own = false, paused = false): OrderCard[] {
  const index = numberIndex(events);
  return orders.map((o) => cardOf(o, events, index, tick, hz, own, paused)).reverse();
}

/** The orders in progress (the rail's badge): sent, not yet at the station, and not ahead of the tick shown. */
export function inProgress(cards: readonly OrderCard[]): number {
  return cards.filter((c) => c.state === 'sent' && !c.ahead).length;
}

/** The Orders panel's reading: its cards and how many are in progress (the panel's head and the rail's badge). */
export interface OrdersView {
  cards: OrderCard[];
  count: number;
}

const NONE: OrdersView = { cards: [], count: 0 };

/**
 * The orders now: the store's record at the landed tick (notes §3.2, as the alert queue reads it), in the session's clock,
 * named as the lens names tracks (under View as by identity, the Lenses constraint), and paused or playing as the store
 * says. The operator's in every lens, as the alert queue is. Never a store value: derived state stays out of it.
 */
export function ordersNow(s: Pick<SkeinState, 'orders' | 'events' | 'landed' | 'session' | 'lens' | 'playing'>): OrdersView {
  if (s.orders.length === 0) return NONE;
  const cards = orderCards(s.orders, s.events, s.landed ?? 0, s.session?.tickHz ?? 10, s.lens === 'view', !s.playing);
  return { cards, count: inProgress(cards) };
}
