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
import { decodeDroneView, decodeStationDrone } from '../transport/decode';
import { ACTIVITY_CODE, CLIMB_CODE, CONTACT_STRIDE, FLEET_STRIDE } from '../transport/frame';
import type { DroneView, OperatorInput, RecordedInput, SessionInfo, SimEvent, SimTransport } from '../transport/types';
import { PRIORITY, RELAY_WORD, droneGhostLabel, droneLabel } from './labels';
import { CLIMBED_CAPTIONS, layerGroups } from './layers';
import { climbStatus, droneModel } from './lists';
import { type OrderRecord, orderCards, receiptAt, replayedOrders } from './orders';
import { OrderCardView } from './OrdersPanel';
import { CLIMBED_NOTE, CLIMBED_SILENT_NOTE, RELAY_NOTE, climbCardData, ownClimbNote, stationCard } from './stationCard';
import { describe as describeEvent, receiptText } from './timelineMath';

/*
 * Heal on the console (docs/specs/2026-11-21-heal-console.md): the climbed chevron, the relay's name, a drone's own account
 * under View as, and an order's receipt. What the operator's picture says of them is the station's reading (CONTACT's
 * `climb`, `StationDroneInfo`, the `IntentReceipt` events); View as reads the drone's own state (`DroneView`).
 */

const fixture = (name: string): unknown => JSON.parse(readFileSync(new URL(`../transport/fixtures/${name}`, import.meta.url), 'utf8'));
const [silent, heard] = (fixture('station-drone.json') as unknown[]).map((v) => decodeStationDrone(v));
const own = decodeDroneView(fixture('drone-view.json'));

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

describe('the card says the climb from the lens’s own source (items 2 and 3)', () => {
  // The fixtures: the station reads D5 as climbed and the relay; drone 12's own view says it climbed at tick 2900 and is the relay.
  const station = { ...heard, tick: 3600 };
  const view: DroneView = { ...own, id: station.id, tick: 3600 };

  test('Picture and Truth read the station’s card alone: the relay’s sentence, a climbed drone’s, none without the flag', () => {
    for (const lens of ['picture', 'truth'] as const) {
      expect(climbCardData(lens, station.id, 3600, station, undefined, 10)).toEqual({ relay: true, note: RELAY_NOTE });
      expect(climbCardData(lens, station.id, 3600, { ...station, relay: false }, undefined, 10)).toEqual({ relay: false, note: CLIMBED_NOTE });
      // The drone's own view, though it says relay, is not read: the station's card has no climb, so the card says none.
      expect(climbCardData(lens, station.id, 3600, { ...station, climbed: false, relay: false }, view, 10)).toBeNull();
      // Another drone's answer, or one for a later tick than the frame shown, says nothing.
      expect([climbCardData(lens, 9, 3600, station, view, 10), climbCardData(lens, station.id, 3599, station, view, 10)]).toEqual([null, null]);
    }
    expect(RELAY_NOTE).toBe('Relay: it reported that it climbed, the station hears it directly, and it holds its place so that its team keeps its link to the station.');
  });

  test('View as reads the drone’s own state alone, each sentence one branch of its own rule', () => {
    expect(climbCardData('view', view.id, 3600, null, view, 10)).toEqual({ relay: true, note: 'It climbed at T+04:50. It is its team’s relay: the station’s heartbeat names it and it hears 5 teammates, so it holds its position.' });
    // The station's reading, though it says relay, is not read: the drone's own view has no climb.
    expect(climbCardData('view', view.id, 3600, station, { ...view, climb: null, relay: false }, 10)).toBeNull();
    expect(climbCardData('view', view.id, 3600, station, undefined, 10)).toBeNull();
    const climb = { tick: 2900, rank: 0, heard: 6 };
    expect(ownClimbNote({ climb, relay: false, teammates: 0 }, 10)).toBe('It climbed at T+04:50. It is not the relay: it hears no teammate to relay for, so it carries on with its task.');
    expect(ownClimbNote({ climb, relay: false, teammates: 2 }, 10)).toBe('It climbed at T+04:50. It is not the relay: no station heartbeat it heard in the last 10 s names it, so it carries on with its task.');
    expect(ownClimbNote({ climb, relay: true, teammates: 1 }, 10)).toContain('it hears 1 teammate, so');
    expect(ownClimbNote({ climb: null, relay: false, teammates: 3 }, 10)).toBeNull();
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
