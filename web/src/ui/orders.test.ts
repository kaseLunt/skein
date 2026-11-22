import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, onTestFinished, test, vi } from 'vitest';
import type { OperatorInput, SessionInfo, SimEvent } from '../transport/types';
import { type OrderCard, type OrderRecord, ORDER_CHIP, inProgress, orderCards, orderOf, ordersNow } from './orders';
import { type SkeinState, useStore } from '../state/store';
import type { Frame } from '../transport/frame';
import { OrderCardView, readOrders, rereads, subscribeOrders } from './OrdersPanel';
import { FIGURE_MS } from './rates';

const watch: OperatorInput = { AddWatchArea: { name: 'Ridge watch', priority: 2, polygon: [{ e: 100, n: 100 }, { e: 300, n: 100 }, { e: 300, n: 400 }] } };
const high = (h: boolean): OperatorInput => ({ SetTrackPriority: { track: { origin: 12, seq: 3 }, high: h } });
const applied = (tick: number, input: OperatorInput): SimEvent => ({ tick, kind: { OperatorInput: input } });
const confirmed: SimEvent = { tick: 50, kind: { TrackConfirmed: { track: { origin: 12, seq: 3 }, number: 39 } } };
const order = (id: number, input: OperatorInput, sent: number, tick: number | null, refused: string | null = null): OrderRecord => ({ id, input, sent, tick, refused });
/** The survivor of the merges below, numbered before our track: a merge keeps the smaller number and retires the larger (ledger.rs). */
const survivor: SimEvent = { tick: 40, kind: { TrackConfirmed: { track: { origin: 7, seq: 2 }, number: 38 } } };
const dropOf = (tick: number, origin: number, seq: number, number: number): SimEvent => ({ tick, kind: { TrackDropped: { track: { origin, seq }, number, last_measured: { e: 0, n: 0, tick: tick - 300 }, neighbor: null } } });

test('one card per input, newest first: SENT until the station applies it, then AT STATION, its past in muted words (F30)', () => {
  const cards = orderCards([order(1, watch, 100, 101), order(2, high(true), 200, null)], [confirmed, applied(101, watch)], 300, 10);
  expect(cards.map((c) => [c.title, c.state, c.past, c.ahead])).toEqual([
    ['High priority · T039', 'sent', '', false],
    ['Watch area · Ridge watch · P1', 'at-station', 'sent T+00:10', false],
  ]);
  expect(cards[1].go).toEqual({ kind: 'box', e0: 100, n0: 100, e1: 300, n1: 400 });
  expect(cards.map((c) => c.target)).toEqual(['T039', 'Watch area · Ridge watch · P1']);
  expect(inProgress(cards)).toBe(1);
});

test("while paused an order the station has not applied says it applies on play, in its muted words beside SENT; playing, nothing more; never one ahead, nor one at the station (Task 12d B2)", () => {
  const orders = [order(1, watch, 100, 101), order(2, high(true), 200, null)];
  const events = [confirmed, applied(101, watch)];
  const past = (paused: boolean, tick = 300) => orderCards(orders, events, tick, 10, false, paused).map((c) => [c.state, c.past]);
  expect(past(true)).toEqual([
    ['sent', 'applies on play'],
    ['at-station', 'sent T+00:10'],
  ]);
  expect(past(false)).toEqual([
    ['sent', ''],
    ['at-station', 'sent T+00:10'],
  ]);
  // After a seek back to 100 the area waits again and applies on play; the high priority, sent later, is ahead: no words.
  expect(past(true, 100)).toEqual([
    ['sent', ''],
    ['sent', 'applies on play'],
  ]);
  // The panel's reading takes the store's play state; the words stand beside the chip, read after it.
  const s = { orders, events, landed: 300, session: { tickHz: 10 } as SessionInfo, lens: 'picture' as const, playing: false };
  expect([ordersNow(s).cards[0].past, ordersNow({ ...s, playing: true }).cards[0].past]).toEqual(['applies on play', '']);
  expect(renderToStaticMarkup(createElement(OrderCardView, { c: ordersNow(s).cards[0] }))).toContain('>SENT</span><span class="past muted">applies on play</span>');
  // A pause or a play asks the reading again at once.
  const base: SkeinState = { ...useStore.getState(), playing: true };
  expect([rereads({ ...base, playing: false }, base), rereads(base, base)]).toEqual([true, false]);
});

test("a refusal keeps its card with M1d's words; an order sent after the tick shown is ahead and not in progress", () => {
  // The engine's reason, as the store keeps it; the card words it (`refusalText`).
  const cards = orderCards([order(1, watch, 100, null, 'the run ends at tick 12000; an input for tick 12001 would never be applied'), order(2, high(true), 900, 901)], [confirmed], 300, 10);
  expect(cards.map((c) => [c.state, c.detail, c.ahead])).toEqual([
    ['sent', null, true],
    ['refused', 'the run has ended, so nothing more can be applied', false],
  ]);
  expect(inProgress(cards)).toBe(0);
});

test('under View as no card names a station number: titles, refusals and merges name tracks by identity (the Lenses constraint)', () => {
  // A merge as the engine makes one: the survivor keeps the smaller number, 38, and 39 retires (ledger.rs).
  const merged: SimEvent = { tick: 400, kind: { TrackRenamed: { old: { origin: 12, seq: 3 }, new: { origin: 7, seq: 2 }, number: 38, retired: 39 } } };
  const refusal = 'invalid operator input: SetTrackPriority.track T12.3 is not in the operator picture';
  const orders = [order(1, high(true), 200, 201), order(2, high(true), 300, null, refusal)];
  const events = [survivor, confirmed, applied(201, high(true)), merged];
  const own = orderCards(orders, events, 500, 10, true);
  expect(JSON.stringify(own)).not.toMatch(/\bT\d{3}\b/);
  expect(own.map((c) => [c.title, c.detail])).toEqual([
    ['High priority · D12·#3', 'D12·#3 is not in the operator picture'],
    ['High priority · D12·#3', 'its track merged into D7·#2 at T+00:40'],
  ]);
  // The positive control: the operator's names.
  expect(orderCards(orders, events, 500, 10).map((c) => c.detail)).toEqual(['T039 is not in the operator picture', 'its track merged into T038 at T+00:40']);
});

test('high priority ends when it is cleared, or its track drops (design §4.10)', () => {
  const set = [order(1, high(true), 200, 201)];
  const cleared = orderCards(set, [confirmed, applied(201, high(true)), applied(400, high(false))], 500, 10)[0];
  expect([cleared.state, cleared.detail, cleared.past]).toEqual(['ended', 'high priority cleared at T+00:40', 'sent T+00:20 · at station T+00:20']);
  const dropped: SimEvent = { tick: 450, kind: { TrackDropped: { track: { origin: 12, seq: 3 }, number: 39, last_measured: { e: 0, n: 0, tick: 150 }, neighbor: null } } };
  expect(orderCards(set, [confirmed, applied(201, high(true)), dropped], 500, 10)[0].detail).toBe('its track dropped at T+00:45');
  expect(orderCards(set, [confirmed, applied(201, high(true))], 300, 10)[0].state).toBe('at-station');
});

test("a merge carries high priority to its survivor, as the engine does: the card stays AT STATION, says so, and goes to the survivor; only the survivor's clear or drop ends it (I-1)", () => {
  // T041 is HIGH by this order; at 400 it merges into T038 (7.2), which keeps the smaller number: 41 retires. The engine
  // moves the HIGH flag to the survivor (`follow_picture`).
  const t41: SimEvent = { tick: 50, kind: { TrackConfirmed: { track: { origin: 12, seq: 3 }, number: 41 } } };
  const merge: SimEvent = { tick: 400, kind: { TrackRenamed: { old: { origin: 12, seq: 3 }, new: { origin: 7, seq: 2 }, number: 38, retired: 41 } } };
  const log = [survivor, t41, applied(201, high(true)), merge];
  const set = [order(1, high(true), 200, 201)];
  const at = (events: SimEvent[], tick: number, own = false) => {
    const c = orderCards(set, events, tick, 10, own)[0];
    return { title: c.title, state: c.state, detail: c.detail, go: c.go, target: c.target };
  };
  // Before the merge, T041 itself.
  expect(at(log, 399)).toEqual({ title: 'High priority · T041', state: 'at-station', detail: null, go: { kind: 'number', number: 41 }, target: 'T041' });
  // After it: still at the station; the card says where its track went, and its Go to goes there and is named for it (the
  // title keeps the order as sent).
  expect(at(log, 420)).toEqual({ title: 'High priority · T041', state: 'at-station', detail: 'its track merged into T038 at T+00:40', go: { kind: 'number', number: 38 }, target: 'T038' });
  // Under View as, the survivor by its identity.
  expect(at(log, 420, true)).toEqual({ title: 'High priority · D12·#3', state: 'at-station', detail: 'its track merged into D7·#2 at T+00:40', go: { kind: 'number', number: 38 }, target: 'D7·#2' });
  // The survivor's clear ends it, by its own identity's number.
  const cleared = applied(450, { SetTrackPriority: { track: { origin: 7, seq: 2 }, high: false } });
  expect(at([...log, cleared], 500)).toEqual({ title: 'High priority · T041', state: 'ended', detail: 'high priority cleared at T+00:45', go: { kind: 'number', number: 38 }, target: 'T038' });
  expect(orderCards(set, [...log, cleared], 500, 10)[0].past).toBe('sent T+00:20 · at station T+00:20');
  // So does the survivor's drop.
  expect(at([...log, dropOf(450, 7, 2, 38)], 500)).toMatchObject({ state: 'ended', detail: 'its track dropped at T+00:45' });
  // Our track the survivor (its number the smaller): the other number retires and ours goes on, nothing to say.
  const absorbed: SimEvent = { tick: 400, kind: { TrackRenamed: { old: { origin: 7, seq: 2 }, new: { origin: 12, seq: 3 }, number: 39, retired: 40 } } };
  expect(at([confirmed, applied(201, high(true)), absorbed], 500)).toEqual({ title: 'High priority · T039', state: 'at-station', detail: null, go: { kind: 'number', number: 39 }, target: 'T039' });
  // Under View as its Go to names the identity it holds now: (12.3), which took the other's place, is its own still.
  expect(at([confirmed, applied(201, high(true)), absorbed], 500, true).target).toBe('D12·#3');
});

test('in one tick the station applies inputs first, then its picture changes: a merge or a drop logged after the order, on its tick, follows or ends it', () => {
  const t41: SimEvent = { tick: 50, kind: { TrackConfirmed: { track: { origin: 12, seq: 3 }, number: 41 } } };
  const set = [order(1, high(true), 200, 201)];
  const merge: SimEvent = { tick: 201, kind: { TrackRenamed: { old: { origin: 12, seq: 3 }, new: { origin: 7, seq: 2 }, number: 38, retired: 41 } } };
  expect(orderCards(set, [survivor, t41, applied(201, high(true)), merge], 300, 10)[0]).toMatchObject({ state: 'at-station', go: { kind: 'number', number: 38 } });
  expect(orderCards(set, [survivor, t41, applied(201, high(true)), dropOf(201, 12, 3, 41)], 300, 10)[0]).toMatchObject({ state: 'ended', detail: 'its track dropped at T+00:20' });
});

test('a rename that merges nothing keeps the number: its drop or a clear sent on its new identity ends high priority (Task 9 review M4, M5)', () => {
  const renamed: SimEvent = { tick: 300, kind: { TrackRenamed: { old: { origin: 12, seq: 3 }, new: { origin: 3, seq: 1 }, number: 39, retired: null } } };
  const set = [order(1, high(true), 200, 201)];
  const log = [confirmed, applied(201, high(true)), renamed];
  expect(orderCards(set, log, 500, 10)[0]).toMatchObject({ state: 'at-station', detail: null, go: { kind: 'number', number: 39 }, target: 'T039' });
  expect(orderCards(set, log, 500, 10, true)[0]).toMatchObject({ title: 'High priority · D12·#3', target: 'D3·#1' });
  expect(orderCards(set, [...log, dropOf(450, 3, 1, 39)], 500, 10)[0]).toMatchObject({ state: 'ended', detail: 'its track dropped at T+00:45' });
  const cleared = applied(450, { SetTrackPriority: { track: { origin: 3, seq: 1 }, high: false } });
  expect(orderCards(set, [...log, cleared], 500, 10)[0]).toMatchObject({ state: 'ended', detail: 'high priority cleared at T+00:45' });
});

test('an ending counts only after the station applied it and by the tick shown; another track, or a clear of another, ends nothing', () => {
  const set = [order(1, high(true), 200, 201)];
  const other: SimEvent = { tick: 60, kind: { TrackConfirmed: { track: { origin: 5, seq: 1 }, number: 40 } } };
  const base = [confirmed, other, applied(201, high(true))];
  // A clear on the tick the set applied, or before it, is no ending of it (a set and a clear in one tick, the set after).
  const early = orderCards(set, [confirmed, other, applied(201, high(false)), applied(201, high(true))], 500, 10)[0];
  expect(early.state).toBe('at-station');
  // A clear of another track, a merge that retires another number, and another track's drop: still at the station.
  const elsewhere: SimEvent[] = [
    applied(280, { SetTrackPriority: { track: { origin: 5, seq: 1 }, high: false } }),
    { tick: 290, kind: { TrackRenamed: { old: { origin: 8, seq: 1 }, new: { origin: 5, seq: 1 }, number: 40, retired: 42 } } },
    { tick: 300, kind: { TrackDropped: { track: { origin: 5, seq: 1 }, number: 40, last_measured: { e: 0, n: 0, tick: 250 }, neighbor: null } } },
  ];
  expect(orderCards(set, [...base, ...elsewhere], 500, 10)[0].state).toBe('at-station');
  // The drop is past the tick shown: not yet ended; at its tick, ended.
  const dropped: SimEvent = { tick: 450, kind: { TrackDropped: { track: { origin: 12, seq: 3 }, number: 39, last_measured: { e: 0, n: 0, tick: 150 }, neighbor: null } } };
  expect(orderCards(set, [...base, dropped], 449, 10)[0].state).toBe('at-station');
  expect(orderCards(set, [...base, dropped], 450, 10)[0].state).toBe('ended');
  // A clear order ends nothing itself: once applied it stays at the station.
  const clear = orderCards([order(2, high(false), 400, 401)], [confirmed, applied(401, high(false)), dropped], 500, 10)[0];
  expect([clear.title, clear.state, clear.detail]).toEqual(['Clear high priority · T039', 'at-station', null]);
  // A watch area never ends in M1.5.
  expect(orderCards([order(3, watch, 100, 101)], [confirmed, applied(101, watch), dropped], 500, 10)[0].state).toBe('at-station');
});

test('an order applied at a tick after the one shown is not at the station yet; an order the station has not applied stays SENT whatever the log holds', () => {
  // Sent at 200, scheduled for 201: at 200 (paused) it waits; the same content applied earlier is not this order.
  const set = [order(1, watch, 200, 201)];
  expect(orderCards(set, [applied(201, watch)], 200, 10)[0].state).toBe('sent');
  expect(orderCards(set, [applied(150, watch)], 300, 10)[0].state).toBe('sent');
  expect(orderCards(set, [applied(201, watch)], 201, 10)[0].state).toBe('at-station');
  // Its card's Go to: a watch area frames its box; a track goes by its number, none before the log numbered it.
  const unnumbered = orderCards([order(2, { SetTrackPriority: { track: { origin: 9, seq: 9 }, high: true } }, 200, null)], [], 300, 10)[0];
  expect([unnumbered.title, unnumbered.go]).toEqual(['High priority · D9·#9', null]);
  expect(orderCards([order(3, high(true), 200, null)], [confirmed], 300, 10)[0].go).toEqual({ kind: 'number', number: 39 });
});

test('the chips name each state (F30): REFUSED outlined in the attention ink, every other state and AHEAD a filled neutral chip', () => {
  expect(ORDER_CHIP).toEqual({ sent: 'SENT', 'at-station': 'AT STATION', refused: 'REFUSED', ended: 'ENDED' });
  const card = (patch: Partial<OrderCard>): OrderCard => ({ id: 1, title: 'Watch area · Ridge watch · P1', state: 'sent', past: '', detail: null, receipt: null, ahead: false, go: null, target: 'Watch area · Ridge watch · P1', ...patch });
  const chip = (c: OrderCard) => {
    const m = /<span class="([^"]*)" data-testid="order-chip">([^<]*)<\/span>/.exec(renderToStaticMarkup(createElement(OrderCardView, { c })));
    return m ? [m[2], m[1]] : null;
  };
  expect(chip(card({}))).toEqual(['SENT', 'chip neutral filled']);
  expect(chip(card({ state: 'at-station', past: 'sent T+00:10' }))).toEqual(['AT STATION', 'chip neutral filled']);
  expect(chip(card({ state: 'ended', past: 'sent T+00:10 · at station T+00:10' }))).toEqual(['ENDED', 'chip neutral filled']);
  expect(chip(card({ state: 'refused', detail: 'the run has ended, so nothing more can be applied' }))).toEqual(['REFUSED', 'chip attention']);
  // After the tick shown: AHEAD, muted with its card; never the attention ink, whatever became of it.
  expect(chip(card({ ahead: true }))).toEqual(['AHEAD', 'chip neutral filled']);
  expect(chip(card({ state: 'refused', ahead: true, detail: 'the run has ended, so nothing more can be applied' }))).toEqual(['AHEAD', 'chip neutral filled']);
  const ahead = renderToStaticMarkup(createElement(OrderCardView, { c: card({ ahead: true }) }));
  expect(ahead).toMatch(/^<li class="order-card ahead" data-testid="order-card" data-state="sent"/);
  // The past states and the detail beside the chip; a card with nothing to go to keeps its Go to, disabled.
  const refused = renderToStaticMarkup(createElement(OrderCardView, { c: card({ state: 'refused', past: 'sent T+00:10', detail: 'the outline needs at least 3 points, found 2' }) }));
  expect(refused).toContain('<span class="past muted">sent T+00:10</span>');
  expect(refused).toContain('<div class="detail">the outline needs at least 3 points, found 2</div>');
  expect(refused).toMatch(/<button type="button" class="icon-button quiet" aria-label="Go to Watch area · Ridge watch · P1" title="Go to Watch area · Ridge watch · P1" disabled="">/);
});

test('under View as a card names no station number on screen, its Go to\'s name and tooltip included (the Lenses constraint)', () => {
  const merged: SimEvent = { tick: 400, kind: { TrackRenamed: { old: { origin: 12, seq: 3 }, new: { origin: 7, seq: 2 }, number: 38, retired: 39 } } };
  const refusal = 'invalid operator input: SetTrackPriority.track T12.3 is not in the operator picture';
  const orders = [order(1, high(true), 200, 201), order(2, high(true), 300, null, refusal), order(3, high(false), 450, null)];
  const events = [survivor, confirmed, applied(201, high(true)), merged];
  const markup = (own: boolean) => orderCards(orders, events, 500, 10, own).map((c) => renderToStaticMarkup(createElement(OrderCardView, { c }))).join('');
  expect(markup(true)).not.toMatch(/\bT\d{3}\b/);
  expect(markup(true)).toContain('aria-label="Go to D7·#2" title="Go to D7·#2"');
  expect(markup(true)).toContain('aria-label="Go to D12·#3" title="Go to D12·#3"');
  // The positive control: in the picture the same cards name the number, in the words and in the Go to's name.
  expect(markup(false).match(/\bT\d{3}\b/g)?.length).toBeGreaterThan(3);
  expect(markup(false)).toContain('aria-label="Go to T038" title="Go to T038"');
  expect(markup(false)).toContain('aria-label="Go to T039" title="Go to T039"');
});

test("the panel's reading: the store's orders at the landed tick, in the lens's names, and the count in progress; nothing without orders", () => {
  const session = { tickHz: 10 } as SessionInfo;
  const s = { orders: [order(1, watch, 100, 101), order(2, high(true), 200, null)], events: [confirmed, applied(101, watch)], landed: 300, session, lens: 'picture' as const, playing: true };
  const now = ordersNow(s);
  expect([now.cards.map((c) => [c.title, c.state]), now.count]).toEqual([
    [
      ['High priority · T039', 'sent'],
      ['Watch area · Ridge watch · P1', 'at-station'],
    ],
    1,
  ]);
  // Under View as, by identity; the cards and the count the same. Truth is the operator's lens too: by number.
  const own = ordersNow({ ...s, lens: 'view' });
  expect([own.cards.map((c) => c.title), own.count]).toEqual([['High priority · D12·#3', 'Watch area · Ridge watch · P1'], 1]);
  expect(ordersNow({ ...s, lens: 'truth' }).cards[0].title).toBe('High priority · T039');
  // The landed tick, never a later one: before the area applied it is in progress too; after a seek back, both are ahead.
  expect(ordersNow({ ...s, landed: 100 }).count).toBe(1);
  expect(ordersNow({ ...s, landed: 100 }).cards.map((c) => [c.state, c.ahead])).toEqual([
    ['sent', true],
    ['sent', false],
  ]);
  expect(ordersNow({ ...s, landed: null }).cards.every((c) => c.ahead)).toBe(true);
  // The clock in the session's rate.
  expect(ordersNow({ ...s, session: { tickHz: 20 } as SessionInfo }).cards[1].past).toBe('sent T+00:05');
  expect(ordersNow({ ...s, orders: [] })).toEqual({ cards: [], count: 0 });
});

test('the reading is asked again at once for a new record, a pending input applied, a seek landed or a lens switched; never for a frame alone, which moves on every frame while playing (the Render-on-demand constraint)', () => {
  const base: SkeinState = { ...useStore.getState(), orders: [order(1, watch, 100, null)], seeks: 3, lens: 'picture', landed: 100 };
  expect(rereads({ ...base, orders: [...base.orders] }, base)).toBe(true);
  expect(rereads({ ...base, seeks: 4 }, base)).toBe(true);
  expect(rereads({ ...base, lens: 'view' }, base)).toBe(true);
  // The frame that applies an input clears its pending entry, and the map's outline turns solid: the card says AT STATION in
  // the same commit (Task 9 review m-3). `pending` changes only on a send, a schedule, an apply or a branch.
  expect(rereads({ ...base, pending: [] }, base)).toBe(true);
  // A frame: the landed tick, the frame and its events move; the reading waits for its next read, at the figures' 1 Hz.
  const frame = { tick: 101 } as Frame;
  const moved: SkeinState = { ...base, landed: 101, curr: frame, landedFrame: frame, events: [confirmed] };
  expect(rereads(moved, base)).toBe(false);
  expect(rereads(base, base)).toBe(false);
});

test('the shared reading reads every FIGURE_MS, and at once for a new record, a pending input applied, a seek landed or a lens; a frame alone waits for the next read (D1; Task 9 review M2, M8, m-3)', () => {
  vi.useFakeTimers();
  const before = useStore.getState();
  onTestFinished(() => {
    vi.useRealTimers();
    useStore.setState({ session: before.session, lens: before.lens, orders: before.orders, events: before.events, landed: before.landed, pending: before.pending, seeks: before.seeks });
  });
  const pendingArea = [{ id: 1, sent: 100, tick: 101, input: watch }];
  useStore.setState({ session: { tickHz: 10 } as SessionInfo, lens: 'picture', orders: [order(1, watch, 100, 101), order(2, high(true), 200, null)], events: [confirmed, applied(101, watch)], landed: 100, pending: pendingArea });
  const interval = vi.spyOn(globalThis, 'setInterval');
  onTestFinished(() => interval.mockRestore());
  const off = subscribeOrders(() => {});
  onTestFinished(off);
  // Its period: the figures' rate, 1 Hz.
  expect([interval.mock.calls.length, interval.mock.calls[0][1], FIGURE_MS]).toEqual([1, FIGURE_MS, 1000]);
  const states = () => readOrders().cards.map((c) => c.state);
  expect(states()).toEqual(['sent', 'sent']);
  // A frame alone (the landed tick reaches the area's apply tick): the reading waits for its next read, FIGURE_MS on.
  useStore.setState({ landed: 101 });
  expect(states()).toEqual(['sent', 'sent']);
  vi.advanceTimersByTime(FIGURE_MS - 1);
  expect(states()).toEqual(['sent', 'sent']);
  vi.advanceTimersByTime(1);
  expect(states()).toEqual(['sent', 'at-station']);
  // At once: a lens switch, whose names it reads.
  useStore.setState({ lens: 'view' });
  expect(readOrders().cards[0].title).toBe('High priority · D12·#3');
  useStore.setState({ lens: 'picture' });
  expect(readOrders().cards[0].title).toBe('High priority · T039');
  // At once: a seek landed (`seeks` counts it in the same change as the landed tick).
  useStore.setState({ seeks: useStore.getState().seeks + 1, landed: 100 });
  expect(states()).toEqual(['sent', 'sent']);
  // At once: the frame that applies the area clears its pending entry; a frame that applies nothing waits.
  useStore.setState({ landed: 101 });
  expect(states()).toEqual(['sent', 'sent']);
  useStore.setState({ pending: [] });
  expect(states()).toEqual(['sent', 'at-station']);
  // At once: a new record.
  useStore.setState({ orders: [...useStore.getState().orders, order(3, watch, 101, null)] });
  expect(readOrders().cards.length).toBe(3);
});

test('the order a logged input answers: the one this session sent, scheduled for that tick, with the same input, or none (C16; Task 10 review m-4)', () => {
  const polygon = [
    { e: 0, n: 0 },
    { e: 10, n: 0 },
    { e: 10, n: 20 },
  ];
  const ridge: OperatorInput = { AddWatchArea: { name: 'Ridge', priority: 2, polygon } };
  const ford: OperatorInput = { AddWatchArea: { name: 'Ford', priority: 2, polygon } };
  const orders: OrderRecord[] = [
    { id: 1, input: ridge, sent: 10, tick: 12, refused: null },
    { id: 2, input: ridge, sent: 20, tick: 25, refused: null },
    { id: 3, input: ford, sent: 30, tick: null, refused: 'outside the exercise' },
  ];
  // As the engine decodes it: the same content in another object, vertices within the matching tolerance.
  const logged: OperatorInput = { AddWatchArea: { name: 'Ridge', priority: 2, polygon: polygon.map((v) => ({ e: v.e + 1e-6, n: v.n })) } };
  expect([orderOf(orders, logged, 12), orderOf(orders, logged, 25)]).toEqual([1, 2]);
  // Another tick, another input, a refusal (never scheduled), no orders: none.
  expect([orderOf(orders, logged, 13), orderOf(orders, ford, 12), orderOf(orders, ford, 30), orderOf([], logged, 12)]).toEqual([null, null, null, null]);
  // The card's AT STATION reads the same rule from the other side: order 1 is at the station once the log holds its input.
  const events: SimEvent[] = [{ tick: 12, kind: { OperatorInput: logged } }];
  expect(orderCards(orders.slice(0, 1), events, 12, 10).map((c) => c.state)).toEqual(['at-station']);
});
