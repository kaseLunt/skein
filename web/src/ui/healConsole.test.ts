import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { rowClimb } from '../scene/contact';
import { newFocus } from '../scene/focus';
import { newFrameCache } from '../scene/frameCache';
import { DRONE_CLIMBED, DRONE_RELAY, DRONE_SILENT, MARK, marks } from '../scene/marks';
import { SYMBOL_CAPACITY, newSymbolScratch, writeSymbols } from '../scene/Symbols';
import { SYMBOLS, droneCell } from '../scene/symbolGeometry';
import { SymbolWriter } from '../scene/symbolWriter';
import { useStore } from '../state/store';
import { decodeDroneInfo, decodeStationDrone } from '../transport/decode';
import { ACTIVITY_CODE, CLIMB_CODE, CONTACT_STRIDE, FLEET_STRIDE } from '../transport/frame';
import type { DroneInfo, OperatorInput, RecordedInput, SessionInfo, SimEvent, SimTransport, StationDroneInfo } from '../transport/types';
import { droneCard } from './DronePanel';
import { PRIORITY, RELAY_WORD, droneGhostLabel, droneLabel } from './labels';
import { CLIMBED_CAPTIONS, layerGroups } from './layers';
import { climbStatus, droneModel } from './lists';
import { type OrderRecord, orderCards, receiptAt, replayedOrders } from './orders';
import { OrderCardView } from './OrdersPanel';
import { CLIMBED_SILENT_NOTE, climbHead, climbReasons, climbSummary, ownClimb, stationCard, stationClimbLine } from './stationCard';
import { describe as describeEvent, receiptText } from './timelineMath';

/*
 * Heal on the console (docs/specs/2026-11-21-heal-console.md): the climbed chevron, the relay's name, a drone's own account
 * under View as, and an order's receipt. What the operator's picture says of them is the station's reading (CONTACT's
 * `climb`, `StationDroneInfo`, the `IntentReceipt` events); View as reads the drone's own state (`DroneView`).
 */

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`../transport/fixtures/${name}`, import.meta.url), 'utf8'));
const [silent, heard] = (fixture('station-drone.json') as unknown[]).map((v) => decodeStationDrone(v));

/** A display frame of fleet rows `[id, contact, activity, climb]`, each drone 250 m above flat ground. */
function frame(rows: [id: number, silent: number, activity: number, climb: number][]) {
  const c = newFrameCache();
  rows.forEach(([id, contact, activity, climb], i) => {
    c.fleet.set([id, i * 100, 0, 250, contact ? 12 : 0], i * FLEET_STRIDE);
    c.contact.set([id, contact, activity, -1, -1, 0, contact ? id : 0, climb], i * CONTACT_STRIDE);
    c.fleetAgl[i] = 250;
  });
  Object.assign(c, { tick: 400, fleetCount: rows.length, contactCount: rows.length });
  return c;
}

describe('the climbed chevron and the relay, by the frame’s CONTACT code (items 1 and 2)', () => {
  const { Search, Custody } = ACTIVITY_CODE;
  const c = frame([
    [1, 0, Search, CLIMB_CODE.none],
    [2, 0, Search, CLIMB_CODE.climbed],
    [3, 0, Search, CLIMB_CODE.relay],
    [4, 1, Custody, CLIMB_CODE.climbed],
  ]);

  test('the code is read from the row’s own column, none past the rows the frame holds', () => {
    expect([0, 1, 2, 3, 4].map((i) => rowClimb(c, i))).toEqual([CLIMB_CODE.none, CLIMB_CODE.climbed, CLIMB_CODE.relay, CLIMB_CODE.climbed, CLIMB_CODE.none]);
  });

  test('the map: a climbed drone’s cell carries the chevron, heard or silent, and only the relay’s mark carries RELAY', () => {
    const camera = new THREE.OrthographicCamera(-1000, 1000, 1000, -1000, 1, 5000);
    camera.position.set(0, 1000, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera, 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, newFocus());
    const drones = Array.from({ length: marks.count }, (_, k) => k).filter((k) => marks.kind[k] === MARK.drone);
    const climb = DRONE_CLIMBED | DRONE_RELAY;
    expect(drones.map((k) => [marks.a[k], SYMBOLS[marks.cell[k]].name, marks.b[k] & climb, (marks.b[k] & DRONE_SILENT) !== 0])).toEqual([
      [1, 'drone-search', 0, false],
      [2, 'drone-search-climbed', DRONE_CLIMBED, false],
      [3, 'drone-search-climbed', climb, false],
      [4, 'drone-custody-silent-climbed', DRONE_CLIMBED, true],
    ]);
    // The chevron is the cell's own ink, so the label solver keeps clear of it: the climbed cell reaches higher.
    expect(marks.cell[drones[1]]).toBe(droneCell('search', false, false, true));
  });

  test('the label: RELAY where a searcher has none at the middle tier, with the altitude close in; silence and a degraded radio come first', () => {
    const label = (tier: 'far' | 'mid' | 'near', relay: boolean, silentS: number | null = null, condition: 'deaf' | 'jammed' | null = null) => droneLabel(3, Search, 302, tier, silentS, false, condition, 0, false, relay);
    expect(RELAY_WORD).toBe('RELAY');
    expect([label('mid', false), label('far', true)]).toEqual([null, null]);
    expect(label('mid', true)).toEqual({ line1: 'D3', mono: true, line2: 'RELAY', tone: 'plain', priority: PRIORITY.held });
    expect(label('near', true)?.line2).toBe('RELAY · 300 M AGL');
    expect(label('near', false)?.line2).toBe('300 M AGL');
    expect([label('near', true, 7)?.line2, label('near', true, null, 'jammed')?.line2]).toEqual(['LAST 0:07 · 300 M AGL', 'JAMMED · 300 M AGL']);
  });

  test('the Drones list: the relay under Relay, reading relay; a climbed drone that is not reads climbed before its task; each icon the map’s cell', () => {
    const m = droneModel(c, [], 400, 10);
    const rows = m.groups.flatMap((g) => g.rows.map((r) => [g.title, r.name, r.status, 'cell' in r.icon ? SYMBOLS[r.icon.cell].name : null]));
    expect(rows).toEqual([
      ['Out of contact', 'D4', '0:12 · holding', 'drone-custody-silent-climbed'],
      ['Relay', 'D3', 'relay', 'drone-search-climbed'],
      ['Searching', 'D1', 'searching', 'drone-search'],
      ['Searching', 'D2', 'climbed · searching', 'drone-search-climbed'],
    ]);
    // A relay that still reports a slot says so; one that reports none never reads as searching.
    expect([climbStatus(CLIMB_CODE.relay, 'handover', 'handing over T039'), climbStatus(CLIMB_CODE.relay, 'search', 'searching'), climbStatus(CLIMB_CODE.none, 'search', 'searching')]).toEqual(['relay · handing over T039', 'relay', 'searching']);
  });

  test('the legend names the chevron in each lens’s own source, with the map’s cell', () => {
    const row = (lens: 'picture' | 'truth' | 'view') => layerGroups({ lens, viewDrone: lens === 'view' ? 3 : null })[1].rows.find((r) => r.id === 'climbed')!;
    expect([row('picture').caption, row('truth').caption, row('view').caption]).toEqual([CLIMBED_CAPTIONS.station, CLIMBED_CAPTIONS.station, CLIMBED_CAPTIONS.view]);
    expect(row('picture').swatch).toEqual({ kind: 'glyph', cell: droneCell('search', false, false, true), ink: 'friendly' });
    expect(CLIMBED_CAPTIONS.station).toContain('by its last heartbeat');
  });
});

describe('the card says the climb twice over, each under its own name (items 2 and 3; M2 D12)', () => {
  // A heard drone's card is its own record (D12), so its own account of its climb leads, in every lens. The station's
  // reading (what the map shows) stands beside it in Picture and Truth, under the station's name.
  const record = decodeDroneInfo(fixture('drone-info.json'));
  const climb = { tick: 290, rank: 0, heard: 6 };
  const session = { tickHz: 10, forecast_s: 20, search: { cell_m: 100, cols: 103, rows: 103 }, scenario: { areas: [], ground_station: { e: 0, n: 0 } }, terrain: { header: { cols: 1024, rows: 1024, cell_m: 10, height_scale_m: 0.1, height_offset_m: 471 } as never } };
  const card = (own: Pick<DroneInfo, 'climb' | 'relay' | 'teammates'>, lens: 'picture' | 'truth' | 'view' = 'picture') =>
    droneCard({ ...record, ...own }, { lens, viewDrone: lens === 'view' ? record.id : null, viewResult: null, curr: null, events: [], pending: [], coordFormat: 'mgrs' }, session);
  const plain = card({ climb: null, relay: false, teammates: 0 });
  // The station's card for the same drone, at the tick the frame shows.
  const at = (reading: { climbed: boolean; relay: boolean }): StationDroneInfo => ({ ...heard, id: record.id, tick: 400, ...reading });
  const NAMED = 'At the station: its last heartbeat reported the climb and the station hears it directly, so the map names it RELAY.';
  const NOT_DIRECT = 'At the station: its last heartbeat reported the climb, but the station does not hear it directly, so the map does not name it RELAY.';
  const NOT_YET = 'At the station: no heartbeat has reported the climb yet.';
  const WHY_CLIMBED = 'Why it climbed: 10 s or more had passed without the station, and of the 6 drones it heard, itself among them, it ranked lowest: searchers before custodians, then by the value of the task.';
  const task = (c: ReturnType<typeof card>) => c.facts.find((f) => f.label === 'Task')!.value;

  test('the relay by both readings: its own account leads the summary, Task reads relay, WHY gives the two reasons and no option; the station names it too', () => {
    const c = card({ climb, relay: true, teammates: 5 });
    expect(c.summary).toBe('Relay for its team since it climbed at T+00:29: the station’s heartbeat names it, so it holds its place and takes no vehicle, and the team keeps its link through it.');
    expect([task(c), c.reason, c.relay]).toEqual(['relay · holding its place', 'Holding its place as the relay', true]);
    expect(c.why).toEqual([WHY_CLIMBED, 'Why it holds its place: a station heartbeat it heard in the last 10 s names it and it hears 5 teammates, so it is the relay: their reports reach the station through it, and it bids for no vehicle.']);
    // Its record still lists options it weighed, and they are not shown: it will take none of them.
    expect([plain.options.length + plain.held.length > 0, c.options, c.held, c.note]).toEqual([true, [], [], null]);
    expect(c.since.startsWith('climbed ')).toBe(true);
    // A relay's record has no option chosen (it bids for none): its card does not say so as if a round had failed,
    // where any other drone's card with such a record does.
    const unchosen = { ...record, record: { ...record.record, chosen: null } };
    const store = { lens: 'picture' as const, viewDrone: null, viewResult: null, curr: null, events: [], pending: [], coordFormat: 'mgrs' as const };
    expect([droneCard({ ...unchosen, climb: null, relay: false, teammates: 0 }, store, session).note, droneCard({ ...unchosen, climb, relay: true, teammates: 5 }, store, session).note]).toEqual(['No option chosen this round', null]);
    for (const lens of ['picture', 'truth'] as const) {
      expect(stationClimbLine(lens, record.id, 400, at({ climbed: true, relay: true }), true)).toBe(NAMED);
      expect(climbHead(lens, record.id, 400, at({ climbed: true, relay: true }), ownClimb({ climb, relay: true, teammates: 5 }))).toEqual({ relay: true, climbed: true });
    }
  });

  test('the relay by the station’s reading only (the ticks before the drone hears itself named; a climbed drone with no teammate in hearing): the card leads with the climb and says it is not the relay, by the drone’s own rule, and the station’s line and the chip say RELAY', () => {
    const waiting = card({ climb, relay: false, teammates: 5 });
    expect(waiting.summary).toBe(`Climbed at T+00:29, and not the relay yet: no station heartbeat it heard in the last 10 s names it. ${plain.summary}`);
    const alone = card({ climb: { ...climb, heard: 1 }, relay: false, teammates: 0 });
    expect(alone.summary).toBe(`Climbed at T+00:29, and not the relay: it hears no teammate to relay for. ${plain.summary}`);
    expect(alone.why).toEqual(['Why it climbed: 10 s or more had passed without the station, and it heard no teammate, so the climb was its own to make.']);
    // It carries on with its task: Task, the reason and the options are its record's, as any drone's.
    expect([task(waiting), waiting.reason, waiting.relay, waiting.options, waiting.note, waiting.why]).toEqual([task(plain), plain.reason, false, plain.options, plain.note, [WHY_CLIMBED]]);
    expect(stationClimbLine('picture', record.id, 400, at({ climbed: true, relay: true }), true)).toBe(NAMED);
    expect(climbHead('picture', record.id, 400, at({ climbed: true, relay: true }), ownClimb({ climb, relay: false, teammates: 0 }))).toEqual({ relay: true, climbed: true });
  });

  test('the relay by the drone’s own rule only: its account says relay, and the station’s line says what the station has, which is not that; the chip follows the station', () => {
    const c = card({ climb, relay: true, teammates: 2 });
    expect([c.summary.startsWith('Relay for its team since it climbed at T+00:29'), task(c)]).toEqual([true, 'relay · holding its place']);
    const own = ownClimb({ climb, relay: true, teammates: 2 });
    expect(stationClimbLine('picture', record.id, 400, at({ climbed: true, relay: false }), true)).toBe(NOT_DIRECT);
    expect(stationClimbLine('picture', record.id, 400, at({ climbed: false, relay: false }), true)).toBe(NOT_YET);
    expect([climbHead('picture', record.id, 400, at({ climbed: true, relay: false }), own), climbHead('truth', record.id, 400, at({ climbed: false, relay: false }), own)]).toEqual([{ relay: false, climbed: true }, { relay: false, climbed: false }]);
  });

  test('climbed and not the relay, by both: the card leads with the climb, never with its search; a later climber’s reason counts those before it', () => {
    const c = card({ climb: { tick: 520, rank: 1, heard: 6 }, relay: false, teammates: 4 });
    expect(c.summary.startsWith('Climbed at T+00:52, and not the relay yet:')).toBe(true);
    expect(c.why).toEqual(['Why it climbed: 30 s or more had passed without the station with 1 of the 6 drones it heard, itself among them, already climbed; of the rest it ranked lowest: searchers before custodians, then by the value of the task.']);
    expect(stationClimbLine('truth', record.id, 400, at({ climbed: true, relay: false }), true)).toBe(NOT_DIRECT);
  });

  test('each account keeps to its own source: the station’s line is never the drone’s, View as shows no station line, and a drone with no climb on either side shows nothing', () => {
    // The station's words come from the station's card alone: whether the drone itself knows a climb changes none of them.
    expect([stationClimbLine('picture', record.id, 400, at({ climbed: true, relay: true }), false), stationClimbLine('picture', record.id, 400, at({ climbed: true, relay: false }), false)]).toEqual([NAMED, NOT_DIRECT]);
    expect([stationClimbLine('picture', record.id, 400, at({ climbed: false, relay: false }), false), stationClimbLine('picture', record.id, 400, null, true)]).toEqual([null, null]);
    // Another drone's answer, or one for a later tick than the frame shown, says nothing and marks nothing.
    expect([stationClimbLine('picture', 99, 400, at({ climbed: true, relay: true }), true), stationClimbLine('picture', record.id, 399, at({ climbed: true, relay: true }), true)]).toEqual([null, null]);
    expect(climbHead('picture', record.id, 399, at({ climbed: true, relay: true }), null)).toEqual({ relay: false, climbed: false });
    // View as: the drone's own, whatever the station reads.
    expect(stationClimbLine('view', record.id, 400, at({ climbed: true, relay: true }), true)).toBeNull();
    expect([climbHead('view', record.id, 400, at({ climbed: true, relay: true }), null), climbHead('view', record.id, 400, at({ climbed: false, relay: false }), ownClimb({ climb, relay: true, teammates: 1 }))]).toEqual([{ relay: false, climbed: false }, { relay: true, climbed: true }]);
    expect(card({ climb, relay: true, teammates: 5 }, 'view').summary).toBe(card({ climb, relay: true, teammates: 5 }).summary);
    // No climb: the card is the drone's record as before.
    expect([plain.why, plain.relay, plain.summary.includes('limb')]).toEqual([[], false, false]);
    expect(climbSummary(ownClimb({ climb, relay: true, teammates: 1 })!, 10)).toContain('takes no vehicle');
    expect(climbReasons(ownClimb({ climb, relay: true, teammates: 1 })!)[1]).toContain('it hears 1 teammate, so');
  });

  test('a silent drone’s card says its last heartbeat reported the climb, in the past tense, and no more', () => {
    const session = { tickHz: 10, terrain: { header: { cols: 1024, rows: 1024, cell_m: 10, height_scale_m: 0.1, height_offset_m: 471 } as never, heights: new Uint16Array(1024 * 1024) }, scenario: { ground_station: { e: 5115, n: 5115 } } };
    const plain = stationCard(silent, { coordFormat: 'mgrs' }, session);
    const climbed = stationCard({ ...silent, climbed: true }, { coordFormat: 'mgrs' }, session);
    expect([plain.climbed, plain.summary.includes(CLIMBED_SILENT_NOTE)]).toEqual([false, false]);
    expect([climbed.climbed, climbed.summary]).toEqual([true, `${plain.summary} ${CLIMBED_SILENT_NOTE}`]);
  });

  test('Truth: the selected drone’s ghost reads its true height beside TRUE POSITION, at the selection’s rank; any other ghost as before', () => {
    expect(droneGhostLabel(3)).toEqual({ line1: 'D3', mono: true, line2: 'TRUE POSITION', tone: 'truth', priority: PRIORITY.ghost });
    expect(droneGhostLabel(3, 238.6)).toEqual({ line1: 'D3', mono: true, line2: 'TRUE POSITION · 240 M AGL', tone: 'truth', priority: PRIORITY.selected });
  });
});

describe('an order says who has it (item 4)', () => {
  const watch: OperatorInput = { AddWatchArea: { name: 'Loop west', priority: 2, polygon: [{ e: 9000, n: 9400 }, { e: 9400, n: 9400 }, { e: 9400, n: 9750 }] } };
  const patrol: OperatorInput = { SetPatrolArea: { center: { e: 5115, n: 5115 }, radius: 900 } };
  const receipt = (tick: number, version: number, received: number, fleet = 6): SimEvent => ({ tick, kind: { IntentReceipt: { version, received, fleet } } });
  const applied = (tick: number, input: OperatorInput): SimEvent => ({ tick, kind: { OperatorInput: input } });
  const order = (id: number, input: OperatorInput, tick: number): OrderRecord => ({ id, input, sent: tick - 1, tick, refused: null });
  // Stranded's shape: the order applied at tick 280 with nobody to hear it, the count moving from tick 405 to 410.
  const log = [applied(280, watch), receipt(280, 1, 0), ...[1, 2, 3, 4, 5, 6].map((n) => receipt(404 + n, 1, n))];

  test('the words: n of m, and all m once every drone reports it', () => {
    expect([receiptText({ received: 0, fleet: 6 }), receiptText({ received: 4, fleet: 6 }), receiptText({ received: 5, fleet: 6 }), receiptText({ received: 6, fleet: 6 })]).toEqual(['received by 0 of 6', 'received by 4 of 6', 'received by 5 of 6', 'received by all 6']);
    expect(describeEvent(receipt(405, 1, 1), () => null, 10)).toBe('Order received by 1 of 6');
  });

  test('the card reads the log’s newest receipt of its own version at the tick shown: none before the station applies it, standing while the team is out, complete after', () => {
    const at = (tick: number) => orderCards([order(1, watch, 280)], log, tick, 10)[0];
    expect([279, 280, 404, 405, 407, 409, 410, 900].map((t) => [at(t).state, at(t).receipt])).toEqual([
      ['sent', null],
      ['at-station', 'received by 0 of 6'],
      ['at-station', 'received by 0 of 6'],
      ['at-station', 'received by 1 of 6'],
      ['at-station', 'received by 3 of 6'],
      ['at-station', 'received by 5 of 6'],
      ['at-station', 'received by all 6'],
      ['at-station', 'received by all 6'],
    ]);
    // Before its time a replayed order reads AHEAD, with no receipt.
    expect([at(100).ahead, at(100).receipt]).toEqual([true, null]);
    expect(renderToStaticMarkup(createElement(OrderCardView, { c: at(407) }))).toContain('<div class="receipt" data-testid="order-receipt">received by 3 of 6</div>');
    expect(renderToStaticMarkup(createElement(OrderCardView, { c: at(279) }))).not.toContain('order-receipt');
  });

  test('each order reads its own version; an input the station made no version for has no receipt', () => {
    const second: OperatorInput = { AddWatchArea: { ...('AddWatchArea' in watch ? watch.AddWatchArea : (null as never)), name: 'Second' } };
    // Version 1 made at 280 and version 2 at 330; a patrol area at 300 changes no intent, while version 1's count moves on
    // that same tick.
    const two = [applied(280, watch), receipt(280, 1, 0), applied(300, patrol), receipt(300, 1, 2), applied(330, second), receipt(330, 1, 3), receipt(330, 2, 0), receipt(340, 2, 4), receipt(341, 1, 6)];
    expect([receiptAt(two, 280, 900), receiptAt(two, 330, 900), receiptAt(two, 300, 900)]).toEqual([{ version: 1, received: 6, fleet: 6 }, { version: 2, received: 4, fleet: 6 }, null]);
    expect(receiptAt(two, 330, 335)).toEqual({ version: 2, received: 0, fleet: 6 });
    const cards = orderCards([order(1, watch, 280), order(2, patrol, 300), order(3, second, 330)], two, 900, 10);
    expect(cards.map((c) => [c.title.split(' · ')[0], c.receipt])).toEqual([['Watch area', 'received by 4 of 6'], ['Patrol area', null], ['Watch area', 'received by all 6']]);
  });

  test('a patrol area applied on the tick another input makes a version has no receipt of its own', () => {
    // The station makes one version for a tick's inputs by their net effect: here the watch area's. The patrol area goes out
    // under its own sequence, which no heartbeat reports, so the station holds no receipt for it.
    const both = [applied(301, watch), applied(301, patrol), receipt(301, 1, 0), receipt(310, 1, 6)];
    const cards = orderCards([order(1, watch, 301), order(2, patrol, 301)], both, 500, 10);
    expect(cards.map((c) => [c.title.split(' · ')[0], c.receipt])).toEqual([['Patrol area', null], ['Watch area', 'received by all 6']]);
  });

  test('a replayed log’s operator inputs are the session’s first orders, each sent the tick before it applies; exercise entries are none', () => {
    const replay: RecordedInput[] = [{ tick: 280, input: watch }, { tick: 300, exercise: { LiftJammer: { id: 1 } } }, { tick: 330, input: patrol }];
    expect(replayedOrders(replay, 7)).toEqual([
      { id: 8, input: watch, sent: 279, tick: 280, refused: null },
      { id: 9, input: patrol, sent: 329, tick: 330, refused: null },
    ]);
    const before = useStore.getState().pendingSeq;
    useStore.getState().setSession({} as SimTransport, { tickHz: 10, terrain: null } as unknown as SessionInfo, 0, false, replay);
    const s = useStore.getState();
    expect([s.orders.map((o) => [o.id, o.tick]), s.pendingSeq, s.pending]).toEqual([[[before + 1, 280], [before + 2, 330]], before + 2, []]);
    // A session with no log starts with none, as before.
    useStore.getState().setSession({} as SimTransport, { tickHz: 10, terrain: null } as unknown as SessionInfo);
    expect(useStore.getState().orders).toEqual([]);
  });
});
