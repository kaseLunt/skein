import { boxOf } from '../scene/flight';
import type { SkeinState } from '../state/store';
import type { OperatorInput, SimEvent } from '../transport/types';
import type { AlertGo } from './alerts';
import { formatClock } from './format';
import { sameInput } from './intent';
import { priorityLabel } from './priority';
import { refusalText } from './refusal';
import { type NumberIndex, lensName, numberIndex } from './trackNames';

/*
 * The orders log (design §4.10, F30; C12): one card per operator input sent this session, from the store's record joined to
 * the event log at the tick shown. Pure. M2b adds receipts (`RECEIVED 31/50`, `DONE`), M3 acceptance and drafts.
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
  /** The refusal's words, or what ended it; null otherwise. */
  detail: string | null;
  /** Sent after the tick shown (after a seek back): muted, `AHEAD`. */
  ahead: boolean;
  go: AlertGo | null;
}

/**
 * When high priority on number `number`, applied at `from`, ended by `tick`, and why: cleared, or its track dropped or merged
 * (the survivor named as the lens names it, `lensName`: by number, or under View as, `own`, by its identity).
 */
function endOf(events: SimEvent[], index: NumberIndex, number: number, from: number, tick: number, hz: number, own: boolean): { at: number; why: string } | null {
  for (const e of events) {
    if (e.tick <= from || e.tick > tick) continue;
    const k = e.kind;
    if ('TrackDropped' in k && k.TrackDropped.number === number) return { at: e.tick, why: `its track dropped at ${formatClock(e.tick, hz)}` };
    if ('TrackRenamed' in k && k.TrackRenamed.retired === number) {
      const into = lensName(own)(k.TrackRenamed.new, k.TrackRenamed.number);
      return { at: e.tick, why: `its track merged into ${into} at ${formatClock(e.tick, hz)}` };
    }
    if ('OperatorInput' in k && 'SetTrackPriority' in k.OperatorInput && !k.OperatorInput.SetTrackPriority.high && index.at(k.OperatorInput.SetTrackPriority.track, e.tick) === number) {
      return { at: e.tick, why: `high priority cleared at ${formatClock(e.tick, hz)}` };
    }
  }
  return null;
}

function cardOf(o: OrderRecord, events: SimEvent[], index: NumberIndex, tick: number, hz: number, own: boolean): OrderCard {
  const i = o.input;
  // Applied at the tick it was scheduled for, its own content (the engine applies an input at that tick, `sim.rs`), by the
  // tick shown: after a seek back it waits again.
  const applied = o.tick === null ? undefined : events.find((e) => e.tick === o.tick && 'OperatorInput' in e.kind && sameInput(e.kind.OperatorInput, i));
  const appliedAt = applied !== undefined && applied.tick <= tick ? applied.tick : null;
  let title = 'Patrol area';
  let go: AlertGo | null = null;
  let end: { at: number; why: string } | null = null;
  // The track an input names, as the lens names it: the refusal's words take it too.
  let name: string | undefined;
  if ('AddWatchArea' in i) {
    const a = i.AddWatchArea;
    title = `Watch area · ${a.name} · ${priorityLabel(a.priority)}`;
    go = boxOf(a.polygon);
  } else if ('SetTrackPriority' in i) {
    const { track, high } = i.SetTrackPriority;
    const number = index.at(track, o.tick ?? o.sent);
    name = lensName(own)(track, number);
    title = `${high ? 'High priority' : 'Clear high priority'} · ${name}`;
    go = number === null ? null : { kind: 'number', number };
    if (high && number !== null && appliedAt !== null) end = endOf(events, index, number, appliedAt, tick, hz, own);
  }
  const state: OrderState = o.refused !== null ? 'refused' : end !== null ? 'ended' : appliedAt !== null ? 'at-station' : 'sent';
  const past = [state !== 'sent' ? `sent ${formatClock(o.sent, hz)}` : '', state === 'ended' ? `at station ${formatClock(appliedAt!, hz)}` : ''].filter((x) => x !== '').join(' · ');
  const detail = o.refused !== null ? refusalText(o.refused, name) : (end?.why ?? null);
  return { id: o.id, title, state, past, detail, ahead: o.sent > tick, go };
}

/**
 * The Orders panel's cards at `tick`, newest first (design §4.10). Under View as (`own`) every track is named by its
 * identity, never by station number (the Lenses constraint); the cards and their states are the same.
 */
export function orderCards(orders: readonly OrderRecord[], events: SimEvent[], tick: number, hz: number, own = false): OrderCard[] {
  const index = numberIndex(events);
  return orders.map((o) => cardOf(o, events, index, tick, hz, own)).reverse();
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
 * named as the lens names tracks (under View as by identity, the Lenses constraint). The operator's in every lens, as the
 * alert queue is. Never a store value: derived state stays out of it.
 */
export function ordersNow(s: Pick<SkeinState, 'orders' | 'events' | 'landed' | 'session' | 'lens'>): OrdersView {
  if (s.orders.length === 0) return NONE;
  const cards = orderCards(s.orders, s.events, s.landed ?? 0, s.session?.tickHz ?? 10, s.lens === 'view');
  return { cards, count: inProgress(cards) };
}
