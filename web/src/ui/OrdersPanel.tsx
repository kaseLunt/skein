import { type CSSProperties, type FocusEvent, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { type SkeinState, useStore } from '../state/store';
import { goTo } from './goTo';
import { CenterOnIcon } from './icons';
import { TITLES, moveFocusIn } from './ListPanel';
import { type OrderCard, type OrdersView, ORDER_CHIP, ordersNow } from './orders';
import { FIGURE_MS, PULSE_MS } from './rates';

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A card's Go to, which the keyboard moves among (↑ ↓ Home End) and the focus goes back to. */
const GO_TO = '.order-card .icon-button:not(:disabled)';

/**
 * The one reading of the orders that the panel and the rail's badge share, so the two never disagree (as the bell and the
 * rail share theirs, Task 7 review m-12): read every `FIGURE_MS` while either shows (the Render-on-demand constraint), and
 * again at once when the store's record changes (an order sent, scheduled, refused, or discarded by a branch), an input
 * applies (`pending`), a seek lands (`seeks`, as the lists read it) or the lens switches (its names). Never on `landed` alone,
 * which moves on every frame while playing. It writes nothing to the store.
 */
const reading = {
  value: { cards: [], count: 0 } as OrdersView,
  listeners: new Set<() => void>(),
  stop: null as (() => void) | null,
};

/** What the reading follows live (`rereads`). */
type Followed = Pick<SkeinState, 'orders' | 'pending' | 'seeks' | 'lens' | 'playing'>;

/**
 * Whether a store change asks the orders' reading again at once (`useOrders`): the record changed; an input was sent,
 * scheduled, applied or discarded (`pending`: the frame that applies one clears it as the map's outline turns solid, so the
 * card says AT STATION in the same commit, Task 9 review m-3); a seek landed; the lens switched; or play or pause (a card
 * still SENT applies on play while paused, Task 12d B2). Never a frame alone (`landed`, `curr`, `events`), which would read
 * it at the frame rate while playing: `pending` changes on none (`stillPending` keeps its array when nothing applies). Pure.
 */
export function rereads(s: Followed, p: Followed): boolean {
  return s.orders !== p.orders || s.pending !== p.pending || s.seeks !== p.seeks || s.lens !== p.lens || s.playing !== p.playing;
}

function sampleOrders(): void {
  const next = ordersNow(useStore.getState());
  if (next === reading.value || sameJson(next, reading.value)) return;
  reading.value = next;
  for (const l of reading.listeners) l();
}

/** Follow the reading (`useOrders`'s subscription): the first listener starts its reads, the last one gone stops them. */
export function subscribeOrders(listener: () => void): () => void {
  reading.listeners.add(listener);
  if (reading.listeners.size === 1) {
    sampleOrders();
    const timer = setInterval(sampleOrders, FIGURE_MS);
    const off = useStore.subscribe((s, p) => {
      if (rereads(s, p)) sampleOrders();
    });
    reading.stop = () => {
      clearInterval(timer);
      off();
    };
  }
  return () => {
    reading.listeners.delete(listener);
    if (reading.listeners.size > 0) return;
    reading.stop?.();
    reading.stop = null;
  };
}

/** The reading now (`useOrders`'s snapshot). */
export function readOrders(): OrdersView {
  return reading.value;
}

/** The orders' cards and the count in progress (design §4.10): the panel's, and the rail's badge's. */
export function useOrders(): OrdersView {
  return useSyncExternalStore(subscribeOrders, readOrders);
}

/**
 * The Orders panel (design §4.10; notes §4.1; C12): one card per operator input sent this session, newest first, refusals
 * included, each with its state's chip; its head counts the orders in progress, as the rail's badge does. The operator's in
 * every lens, as the alert queue is; under View as its cards name tracks by identity (the Lenses constraint). Go to frames a
 * watch area or selects a track, returning to the operator picture first (`goTo`). The focus never falls to the page (design
 * §10.1): a card a branch discards, or whose Go to turns off, hands it to the panel's heading. A jump to an area input asks
 * for its card (`orderReveal`, C16): the panel brings it into view and marks it with the alert rows' pulse, and the focus
 * stays on the mark or button pressed (F34; Task 10 review m-4).
 */
export function OrdersPanel() {
  const { cards, count } = useOrders();
  const body = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const reveal = useStore((s) => s.orderReveal);
  // The card a jump showed, marked for the pulse's whole `PULSE_MS`.
  const [marked, setMarked] = useState<number | null>(null);
  useEffect(() => {
    if (reveal === null) return;
    const card = body.current?.querySelector<HTMLElement>(`[data-id="${reveal}"]`);
    if (!card) return;
    card.scrollIntoView({ block: 'nearest' });
    setMarked(reveal);
    useStore.getState().revealOrder(null);
  }, [reveal, cards]);
  useEffect(() => {
    if (marked === null) return;
    const t = setTimeout(() => setMarked(null), PULSE_MS);
    return () => clearTimeout(t);
  }, [marked]);
  // The card whose Go to had the focus, by its id.
  const focused = useRef<string | null>(null);
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    focused.current = (e.target as HTMLElement).closest<HTMLElement>('[data-id]')?.dataset.id ?? null;
  };
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    const to = e.relatedTarget;
    // Moved elsewhere on purpose: forgotten; within the list, the control it moved to notes itself.
    if (to !== null) {
      if (!body.current?.contains(to as Node)) focused.current = null;
      return;
    }
    // To nothing: a control removed or turned off under the focus (rescued at that commit), or one that blurred in place;
    // forgotten if it still stands a frame on and holds no focus.
    const el = e.target as HTMLElement;
    requestAnimationFrame(() => {
      if (el.isConnected && !el.matches(':disabled') && document.activeElement !== el) focused.current = null;
    });
  };
  // A press outside the list (the map, which takes no focus) ends the memory before the focus moves, as the lists do.
  useEffect(() => {
    const press = (e: PointerEvent) => {
      if (focused.current !== null && !(e.target instanceof Node && body.current?.contains(e.target))) focused.current = null;
    };
    document.addEventListener('pointerdown', press, true);
    return () => document.removeEventListener('pointerdown', press, true);
  }, []);
  // After the cards change: a focus fallen to the page from a card's Go to goes back to it where it still stands and takes
  // the focus, else to the heading.
  useLayoutEffect(() => {
    const id = focused.current;
    if (id === null || (document.activeElement !== null && document.activeElement !== document.body)) return;
    const go = body.current?.querySelector<HTMLButtonElement>(`[data-id="${id}"] .icon-button`);
    if (go && !go.disabled) go.focus();
    else {
      focused.current = null;
      head.current?.focus();
    }
  }, [cards]);
  return (
    <section className="list-slot orders-panel" data-testid="orders-panel" aria-label={TITLES.orders} style={{ '--pulse': `${PULSE_MS}ms` } as CSSProperties}>
      <div className="list-head">
        <h2 ref={head} tabIndex={-1}>
          {TITLES.orders}
        </h2>
        {/*
          What the rail's badge counts, the orders sent and not yet at the station, named in sight as the Alerts panel's head
          names its count (Q13): `1 in progress`, and with none, `0 in progress`. A bare figure read as the count of the cards
          below it, `0` beside an order AT STATION (Task 12e; the third cold visitor).
        */}
        <span data-testid="orders-head-count">
          <span data-testid="orders-count">{count}</span> in progress
        </span>
      </div>
      <div ref={body} className="list-body" onFocus={onFocus} onBlur={onBlur} onKeyDown={(e) => moveFocusIn(e.currentTarget, GO_TO, e)}>
        {cards.length === 0 ? (
          <p className="list-note">No orders sent this session</p>
        ) : (
          <ul className="order-cards">
            {cards.map((c) => (
              <OrderCardView key={c.id} c={c} onset={c.id === marked} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/**
 * An order's card (design §4.10; notes §4.1): its title and Go to, named for where it goes (`target`: after a merge, the
 * survivor); its state's chip, `REFUSED` outlined in the attention ink and every other state a filled neutral chip on the
 * raised ground, with the states before it in muted words beside it; then the refusal's words, what ended it, or the merge it
 * followed; then who holds it (`received by 4 of 6`). One sent after the tick shown reads `AHEAD`, muted with its card. One a
 * jump showed pulses once (`onset`).
 */
export function OrderCardView({ c, onset = false }: { c: OrderCard; onset?: boolean }) {
  const tone = !c.ahead && c.state === 'refused' ? 'chip attention' : 'chip neutral filled';
  return (
    <li className={`order-card${c.ahead ? ' ahead' : ''}${onset ? ' onset' : ''}`} data-testid="order-card" data-state={c.state} data-id={c.id}>
      <div className="line1">
        <span className="order-title">{c.title}</span>
        <span className="spacer" />
        <button type="button" className="icon-button quiet" aria-label={`Go to ${c.target}`} title={`Go to ${c.target}`} disabled={c.go === null} onClick={() => c.go && goTo(c.go)}>
          <CenterOnIcon />
        </button>
      </div>
      <div className="line2">
        <span className={tone} data-testid="order-chip">
          {c.ahead ? 'AHEAD' : ORDER_CHIP[c.state]}
        </span>
        {c.past && <span className="past muted">{c.past}</span>}
      </div>
      {c.detail && <div className="detail">{c.detail}</div>}
      {/* Who holds it, by the station's count of the versions its heartbeats report (heal console design, item 4). */}
      {c.receipt && (
        <div className="receipt" data-testid="order-receipt">
          {c.receipt}
        </div>
      )}
    </li>
  );
}
