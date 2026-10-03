import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import type { OperatorInput, SessionInfo, SimEvent } from '../transport/types';
import { type OrderCard, type OrderRecord, ORDER_CHIP, inProgress, orderCards, ordersNow } from './orders';
import { type SkeinState, useStore } from '../state/store';
import type { Frame } from '../transport/frame';
import { OrderCardView, rereads } from './OrdersPanel';

const watch: OperatorInput = { AddWatchArea: { name: 'Ridge watch', priority: 2, polygon: [{ e: 100, n: 100 }, { e: 300, n: 100 }, { e: 300, n: 400 }] } };
const high = (h: boolean): OperatorInput => ({ SetTrackPriority: { track: { origin: 12, seq: 3 }, high: h } });
const applied = (tick: number, input: OperatorInput): SimEvent => ({ tick, kind: { OperatorInput: input } });
const confirmed: SimEvent = { tick: 50, kind: { TrackConfirmed: { track: { origin: 12, seq: 3 }, number: 39 } } };
const order = (id: number, input: OperatorInput, sent: number, tick: number | null, refused: string | null = null): OrderRecord => ({ id, input, sent, tick, refused });

test('one card per input, newest first: SENT until the station applies it, then AT STATION, its past in muted words (F30)', () => {
  const cards = orderCards([order(1, watch, 100, 101), order(2, high(true), 200, null)], [confirmed, applied(101, watch)], 300, 10);
  expect(cards.map((c) => [c.title, c.state, c.past, c.ahead])).toEqual([
    ['High priority · T039', 'sent', '', false],
    ['Watch area · Ridge watch · P1', 'at-station', 'sent T+00:10', false],
  ]);
  expect(cards[1].go).toEqual({ kind: 'box', e0: 100, n0: 100, e1: 300, n1: 400 });
  expect(inProgress(cards)).toBe(1);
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

test('under View as no card names a station number: titles, refusals and endings name tracks by identity (the Lenses constraint)', () => {
  const merged: SimEvent = { tick: 400, kind: { TrackRenamed: { old: { origin: 12, seq: 3 }, new: { origin: 7, seq: 2 }, number: 41, retired: 39 } } };
  const refusal = 'invalid operator input: SetTrackPriority.track T12.3 is not in the operator picture';
  const orders = [order(1, high(true), 200, 201), order(2, high(true), 300, null, refusal)];
  const events = [confirmed, applied(201, high(true)), merged];
  const own = orderCards(orders, events, 500, 10, true);
  expect(JSON.stringify(own)).not.toMatch(/\bT\d{3}\b/);
  expect(own.map((c) => [c.title, c.detail])).toEqual([
    ['High priority · D12·#3', 'D12·#3 is not in the operator picture'],
    ['High priority · D12·#3', 'its track merged into D7·#2 at T+00:40'],
  ]);
  // The positive control: the operator's names.
  expect(orderCards(orders, events, 500, 10).map((c) => c.detail)).toEqual(['T039 is not in the operator picture', 'its track merged into T041 at T+00:40']);
});

test('high priority ends when it is cleared, or its track drops or merges away', () => {
  const set = [order(1, high(true), 200, 201)];
  const cleared = orderCards(set, [confirmed, applied(201, high(true)), applied(400, high(false))], 500, 10)[0];
  expect([cleared.state, cleared.detail, cleared.past]).toEqual(['ended', 'high priority cleared at T+00:40', 'sent T+00:20 · at station T+00:20']);
  const dropped: SimEvent = { tick: 450, kind: { TrackDropped: { track: { origin: 12, seq: 3 }, number: 39, last_measured: { e: 0, n: 0, tick: 150 }, neighbor: null } } };
  expect(orderCards(set, [confirmed, applied(201, high(true)), dropped], 500, 10)[0].detail).toBe('its track dropped at T+00:45');
  expect(orderCards(set, [confirmed, applied(201, high(true))], 300, 10)[0].state).toBe('at-station');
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
  const card = (patch: Partial<OrderCard>): OrderCard => ({ id: 1, title: 'Watch area · Ridge watch · P1', state: 'sent', past: '', detail: null, ahead: false, go: null, ...patch });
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
  expect(refused).toMatch(/<button type="button" class="icon-button quiet" aria-label="Go to Watch area · Ridge watch · P1" title="Go to" disabled="">/);
});

test('under View as a card names no station number on screen, its Go to\'s name and tooltip included (the Lenses constraint)', () => {
  const merged: SimEvent = { tick: 400, kind: { TrackRenamed: { old: { origin: 12, seq: 3 }, new: { origin: 7, seq: 2 }, number: 41, retired: 39 } } };
  const refusal = 'invalid operator input: SetTrackPriority.track T12.3 is not in the operator picture';
  const orders = [order(1, high(true), 200, 201), order(2, high(true), 300, null, refusal), order(3, high(false), 450, null)];
  const events = [confirmed, applied(201, high(true)), merged];
  const markup = (own: boolean) => orderCards(orders, events, 500, 10, own).map((c) => renderToStaticMarkup(createElement(OrderCardView, { c }))).join('');
  expect(markup(true)).not.toMatch(/\bT\d{3}\b/);
  expect(markup(true)).toContain('aria-label="Go to High priority · D12·#3"');
  // The positive control: in the picture the same cards name the number, in the words and in the Go to's name.
  expect(markup(false).match(/\bT\d{3}\b/g)?.length).toBeGreaterThan(3);
  expect(markup(false)).toContain('aria-label="Go to High priority · T039"');
});

test("the panel's reading: the store's orders at the landed tick, in the lens's names, and the count in progress; nothing without orders", () => {
  const session = { tickHz: 10 } as SessionInfo;
  const s = { orders: [order(1, watch, 100, 101), order(2, high(true), 200, null)], events: [confirmed, applied(101, watch)], landed: 300, session, lens: 'picture' as const };
  const now = ordersNow(s);
  expect([now.cards.map((c) => [c.title, c.state]), now.count]).toEqual([
    [
      ['High priority · T039', 'sent'],
      ['Watch area · Ridge watch · P1', 'at-station'],
    ],
    1,
  ]);
  // Under View as, by identity; the cards and the count the same.
  const own = ordersNow({ ...s, lens: 'view' });
  expect([own.cards.map((c) => c.title), own.count]).toEqual([['High priority · D12·#3', 'Watch area · Ridge watch · P1'], 1]);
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

test('the reading is asked again at once for a new record, a seek landed or a lens switched; never for a frame alone, which moves on every frame while playing (the Render-on-demand constraint)', () => {
  const base: SkeinState = { ...useStore.getState(), orders: [order(1, watch, 100, null)], seeks: 3, lens: 'picture', landed: 100 };
  expect(rereads({ ...base, orders: [...base.orders] }, base)).toBe(true);
  expect(rereads({ ...base, seeks: 4 }, base)).toBe(true);
  expect(rereads({ ...base, lens: 'view' }, base)).toBe(true);
  // A frame: the landed tick, the frame and its events move; the reading waits for its 2 Hz read.
  const frame = { tick: 101 } as Frame;
  const moved: SkeinState = { ...base, landed: 101, curr: frame, landedFrame: frame, events: [confirmed] };
  expect(rereads(moved, base)).toBe(false);
  expect(rereads(base, base)).toBe(false);
});
