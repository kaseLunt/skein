import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  ACTIVITIES,
  ALTERNATIVES,
  EVENT_KINDS,
  INPUTS,
  REASONS,
  decodeActivity,
  decodeAlternative,
  decodeCustodyRule,
  decodeDroneInfo,
  decodeDroneView,
  decodeEvents,
  decodeInput,
  decodeReason,
  decodeStationDrone,
  decodeViewConfig,
} from './decode';
import { FRESH_S } from '../scene/trackState';
import {
  ACTIVITY_CODE,
  CONTACT,
  CLIMB_CODE,
  CONTACT_CODE,
  CONTACT_STRIDE,
  HELD_KIND,
  LINK_KIND,
  MESH,
  MESH_STRIDE,
  RADIO_FLAG,
  STRIDES,
  TRAIL_PERIOD_TICKS,
  TRAIL_SAMPLES,
  TRAIL_STRIDE,
} from './frame';
import { trackPriorityInput, watchAreaInput } from './inputs';
import type { OperatorInput, StationDroneInfo } from './types';

/** A fixture the Rust side generates (`skein web-fixtures`); `committed_web_fixtures_match_the_generator` keeps it current. */
function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
}

const variantOf = (v: unknown) => (typeof v === 'string' ? v : Object.keys(v as object)[0]);

const each =
  <T>(decode: (v: unknown) => T) =>
  (raw: unknown): T[] =>
    (raw as unknown[]).map((v) => decode(v));

/**
 * The drone layer's activity codes by activity name. The app decodes no such file: it codes
 * activities with `ACTIVITY_CODE`, which the test below holds to these.
 */
const activityCodes = (raw: unknown) =>
  Object.fromEntries(Object.entries(raw as Record<string, unknown>).map(([k, v], i) => [decodeActivity(k, `codes[${i}]`), v]));

/**
 * The trail layer's shape: its samples per track, their period in ticks and its row stride. The app decodes no such
 * file: it reads the layer with `TRAIL_SAMPLES`, `TRAIL_PERIOD_TICKS` and `TRAIL_STRIDE`, which the test below holds to it.
 */
const trailLayer = (raw: unknown) => {
  const r = raw as Record<string, unknown>;
  const count = (key: string): number => {
    const v = r[key];
    if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0) throw new Error(`trail-layer.${key}: expected a positive integer, got ${JSON.stringify(v)}`);
    return v;
  };
  return { period_ticks: count('period_ticks'), samples: count('samples'), stride: count('stride') };
};

/** The frame's code tables by name, numbers as written: the app decodes no such file, it codes with the tables below. */
const frameCodes = (raw: unknown) =>
  Object.fromEntries(Object.entries(raw as Record<string, Record<string, unknown>>).map(([k, t]) => [k, Object.fromEntries(Object.entries(t).map(([n, v]) => [n, Number(v)]))]));

/**
 * One engine run's CONTACT and MESH rows at one tick, with the station's card for each CONTACT row's drone at that tick
 * (Task 4 review m-5). The app decodes no such file: it reads the layers through `CONTACT` and `MESH`, which the test
 * below holds to the cards.
 */
const contactLayer = (raw: unknown) => {
  const r = raw as Record<string, unknown>;
  const number = (v: unknown, path: string): number => {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`contact-layer.${path}: expected a finite number, got ${JSON.stringify(v)}`);
    return v;
  };
  const numbers = (key: string) => (r[key] as unknown[]).map((v, i) => number(v, `${key}[${i}]`));
  // The second run (heal console): a climbed drone the station reads as the relay, its rows beside its cards.
  const climb = r.climb as Record<string, unknown>;
  return {
    tick: number(r.tick, 'tick'),
    tick_hz: number(r.tick_hz, 'tick_hz'),
    station_antenna_m: number(r.station_antenna_m, 'station_antenna_m'),
    contact: numbers('contact'),
    mesh: numbers('mesh'),
    station: (r.station as unknown[]).map((v, i) => decodeStationDrone(v, `contact-layer.station[${i}]`)),
    climb: {
      tick: number(climb.tick, 'climb.tick'),
      contact: (climb.contact as unknown[]).map((v, i) => number(v, `climb.contact[${i}]`)),
      station: (climb.station as unknown[]).map((v, i) => decodeStationDrone(v, `contact-layer.climb.station[${i}]`)),
    },
  };
};

/**
 * Fleet groups (D23): a two-group fleet and each id's group by `Fleet::group_of`, ids 0 to N + 1. The app decodes no
 * such file: the roster card's `fleetGroupOf` is held to it (`stationCard.test.ts`).
 */
const fleetGroups = (raw: unknown) => {
  const r = raw as { fleet: unknown; groups: unknown };
  if (!Array.isArray(r.fleet) || !Array.isArray(r.groups)) throw new Error('fleet-groups: expected a list of groups and a group per id');
  return { fleet: r.fleet, groups: r.groups };
};

/** Every fixture file and the decoder the app runs over it. */
const DECODERS: Record<string, (raw: unknown) => unknown> = {
  'activities.json': each(decodeActivity),
  'activity-codes.json': activityCodes,
  'alternatives.json': each(decodeAlternative),
  'contact-layer.json': contactLayer,
  'drone-info.json': decodeDroneInfo,
  'drone-view.json': decodeDroneView,
  'events.json': decodeEvents,
  'fleet-groups.json': fleetGroups,
  'frame-codes.json': frameCodes,
  'inputs.json': each(decodeInput),
  'reasons.json': each(decodeReason),
  'station-drone.json': each(decodeStationDrone),
  'trail-layer.json': trailLayer,
  'view-config.json': decodeViewConfig,
};

describe('the engine contract', () => {
  test('every fixture the generator writes has a decoder', () => {
    const files = readdirSync(new URL('./fixtures/', import.meta.url)).filter((f) => f.endsWith('.json'));
    expect(files.sort()).toEqual(Object.keys(DECODERS).sort());
  });

  // A decoder builds a fresh object from the fields it knows, so a field the engine adds would be
  // dropped without a word. Decoding each fixture back to exactly its JSON fails on any such key.
  test.each(Object.keys(DECODERS))('%s decodes to exactly its JSON: the mirror carries every key', (name) => {
    const raw = fixture(name);
    expect(DECODERS[name](raw)).toStrictEqual(raw);
  });

  test('every event kind decodes, and both sides list the same kinds', () => {
    const events = decodeEvents(fixture('events.json'));
    expect(new Set(events.map((e) => variantOf(e.kind)))).toEqual(new Set(EVENT_KINDS));
  });

  test('every reason decodes, and both sides list the same reasons', () => {
    const reasons = (fixture('reasons.json') as unknown[]).map((r) => decodeReason(r));
    expect(new Set(reasons.map(variantOf))).toEqual(new Set(REASONS));
  });

  test('every activity and alternative decodes, and both sides list the same ones', () => {
    const activities = (fixture('activities.json') as unknown[]).map((a) => decodeActivity(a));
    expect(new Set(activities)).toEqual(new Set(ACTIVITIES));
    const alternatives = (fixture('alternatives.json') as unknown[]).map((a) => decodeAlternative(a));
    expect(new Set(alternatives.map(variantOf))).toEqual(new Set(ALTERNATIVES));
    // A search cell's staleness is sampled both ways, so a change to the type inside the option fails.
    const staleness = alternatives.flatMap((a) => ('Search' in a ? [a.Search.staleness_s] : []));
    expect(staleness.some((s) => s === null)).toBe(true);
    expect(staleness.some((s) => typeof s === 'number')).toBe(true);
  });

  test("the web app's trail layer is the engine's: its samples, their period and its stride (Task 8 review m-3)", () => {
    // The trails read sample s of a row as from tick − s × TRAIL_PERIOD_TICKS, and break at merges by those ticks: a period
    // changed on one side alone would draw every sample at the wrong age and break the wrong segments.
    expect(fixture('trail-layer.json')).toStrictEqual({ samples: TRAIL_SAMPLES, period_ticks: TRAIL_PERIOD_TICKS, stride: TRAIL_STRIDE });
  });

  test("the web app's activity codes are the drone layer's", () => {
    // `ACTIVITY_CODE` is the one table the symbols, badges, labels and fleet bar read codes through.
    expect(fixture('activity-codes.json')).toStrictEqual({ ...ACTIVITY_CODE });
  });

  test('a drone query and a drone view decode', () => {
    const info = decodeDroneInfo(fixture('drone-info.json'));
    expect(info.record.alternatives.map(variantOf)).toEqual(['Hold', 'Search', 'Hold']);
    expect(info.record.alternatives[info.record.chosen!]).toHaveProperty('Hold');
    expect(info.footprint.length).toBeGreaterThan(0);
    const view = decodeDroneView(fixture('drone-view.json'));
    expect(view.tracks[0].confirmed).toBe(true);
    // Its own activity, from its decision record: the View-as symbol's state.
    expect(view.activity).toBe('Handover');
    // The drone's own copy of the operator intent, whole: its version, watch areas and high tracks.
    expect(view.intent.version).toBe(view.intent_version);
    expect(view.intent.areas.length).toBeGreaterThan(0);
    expect(view.intent.high.length).toBeGreaterThan(0);
  });

  test('the view config carries the resolved search grid and sensor limits', () => {
    const c = decodeViewConfig(fixture('view-config.json'));
    // 100 m cells over a 10,230 m tile, and the sensor's range, depression and vehicle height.
    expect(c.search).toEqual({ cell_m: 100, cols: 103, rows: 103 });
    expect(c.sensor).toEqual({ max_range_m: 1500, min_depression_deg: 10, vehicle_height_m: 2 });
    // The evaluator's custody rule (`CUSTODY_RULE`) and its 3σ gate, which the Truth lens words.
    expect(c.custody).toEqual({ rule: { MaxAge: { max_age_s: 5 } }, gate_sigma: 3 });
    expect(decodeCustodyRule('ThreeSigma')).toBe('ThreeSigma');
    expect(decodeCustodyRule({ MaxSigma: { max_sigma_m: 25 } })).toEqual({ MaxSigma: { max_sigma_m: 25 } });
    expect(() => decodeCustodyRule({ MaxAge: {} })).toThrow('rule.MaxAge.max_age_s should be a finite number');
    expect(() => decodeCustodyRule('Nearest')).toThrow('rule should be one of ThreeSigma, MaxAge, MaxSigma');
    expect(() => decodeViewConfig({ ...c, search: { cell_m: 100, cols: 103 } })).toThrow('config.search.rows should be a finite number');
  });

  test('the inputs the web app builds are the ones the engine reads', () => {
    const raw = fixture('inputs.json') as unknown[];
    const engine = raw.map((i) => decodeInput(i));
    expect(new Set(engine.map(variantOf))).toEqual(new Set(INPUTS));
    const web: OperatorInput[] = [
      { SetPatrolArea: { center: { e: 5115, n: 5115 }, radius: 4500 } },
      watchAreaInput(
        'Junction west',
        [
          { e: 2400, n: 4400 },
          { e: 2700, n: 4400 },
          { e: 2700, n: 4800 },
        ],
        2,
      ),
      trackPriorityInput({ origin: 12, seq: 3 }, true),
    ];
    // Against the engine's own JSON, not the decoded fixture: a field the engine requires and the
    // decoder does not know would be dropped on both sides of a decoded comparison.
    expect(web.map(variantOf)).toEqual(raw.map(variantOf));
    web.forEach((input, i) => expect(JSON.parse(JSON.stringify(input))).toStrictEqual(raw[i]));
  });

  test('a drifted shape fails with the path of the field', () => {
    const info = fixture('drone-info.json') as { record: Record<string, unknown> };
    delete info.record.chosen;
    expect(() => decodeDroneInfo(info)).toThrow('drone.record.chosen should be a finite number, found undefined');
    expect(() => decodeReason({ Promoted: { to: 3 } })).toThrow('reason should be one of None, Started');
    expect(() => decodeActivity('Loiter')).toThrow('activity should be one of Idle, Patrol');
    expect(() => decodeAlternative({ Relay: {} })).toThrow('alternative should be one of Hold, Search');
  });

  test('track events carry their station numbers; the drone query names its tracks by them (F38)', () => {
    const kinds = decodeEvents(fixture('events.json')).map((e) => e.kind);
    expect(kinds.find((k) => 'TrackConfirmed' in k)).toEqual({ TrackConfirmed: { track: { origin: 12, seq: 3 }, number: 39 } });
    expect(kinds.find((k) => 'TrackDropped' in k)).toEqual({
      TrackDropped: { track: { origin: 7, seq: 1 }, number: 41, last_measured: { e: 1270, n: 645, tick: 2800 }, neighbor: null },
    });
    expect(kinds.find((k) => 'TrackRenamed' in k)).toEqual({
      TrackRenamed: { old: { origin: 7, seq: 1 }, new: { origin: 12, seq: 3 }, number: 39, retired: 41 },
    });
    // Every take in the operator's log names a numbered track (U10, Task 15); the decoder still admits the type's null.
    expect(kinds.flatMap((k) => ('Custody' in k ? [k.Custody.number] : []))).toEqual([39, 39]);
    expect(decodeDroneInfo(fixture('drone-info.json')).numbers).toEqual([{ track: { origin: 12, seq: 3 }, number: 39 }]);
    expect(decodeViewConfig(fixture('view-config.json')).forecast_s).toBe(20);
  });

  test("the transition events and a drop's last measurement decode; the age threshold is the engine's (notes §3.1; C3)", () => {
    const kinds = decodeEvents(fixture('events.json')).map((e) => e.kind);
    expect(kinds.find((k) => 'CustodyShort' in k)).toEqual({ CustodyShort: { track: { origin: 12, seq: 3 }, number: 39, held: 1, slots: 2 } });
    expect(kinds.flatMap((k) => ('TrackDropped' in k ? [k.TrackDropped.neighbor] : []))).toEqual([null, { number: 39, distance_m: 40 }]);
    expect(decodeViewConfig(fixture('view-config.json')).stale_after_s).toBe(FRESH_S);
  });
});

describe('the M2a frame layers (M2a Task 12)', () => {
  test("the web app's code tables are the engine's: contact, both held kinds, the climb, the radio flags", () => {
    expect(fixture('frame-codes.json')).toStrictEqual({
      contact: { ...CONTACT_CODE },
      held_kind: { ...HELD_KIND },
      link_kind: { ...LINK_KIND },
      climb: { ...CLIMB_CODE },
      radio_flags: { ab_up: RADIO_FLAG.abUp, ba_up: RADIO_FLAG.baUp, weak: RADIO_FLAG.weak, cut: RADIO_FLAG.cut, bridge: RADIO_FLAG.bridge },
    });
  });

  test("the station's card decodes with its 17 keys, a silent drone's slot by its report alone, a heard one the relay", () => {
    const [silent, heard] = (fixture('station-drone.json') as unknown[]).map((v) => decodeStationDrone(v));
    expect(Object.keys(silent).sort()).toEqual(['activity', 'climbed', 'contact', 'deaf', 'footprint', 'group', 'heard_station', 'held', 'held_track', 'id', 'picture_pos', 'pos', 'radio', 'relay', 'reported_tick', 'tick', 'vel']);
    // Its climb as the station reads it (heal console design, items 1 and 2): the heard one reported it and is the relay.
    expect([silent.climbed, silent.relay, heard.climbed, heard.relay]).toEqual([false, false, true, true]);
    expect([silent.contact, silent.group, silent.held_track, silent.held?.slot.track]).toEqual(['Silent', 36, null, { origin: 12, seq: 3 }]);
    expect([heard.contact, heard.group, heard.held_track, heard.held?.handover]).toEqual(['Heard', null, { origin: 12, seq: 3 }, true]);
  });

  test("the web's STRIDES list the three layers at 8, 5 and 5 floats a row (the engine's report: the wasm test, the smoke test)", () => {
    expect([STRIDES.contact, STRIDES.radioLink, STRIDES.mesh]).toEqual([8, 5, 5]);
  });

  test("CONTACT's and MESH's columns, read by frame.ts's offsets, are the station's: each against its drone's card or what the rows count (Task 4 review m-5)", () => {
    const f = contactLayer(fixture('contact-layer.json'));
    // The frame's floats, as the worker posts them, and one card per CONTACT row in the rows' order.
    const contact = Float32Array.from(f.contact);
    const mesh = Float32Array.from(f.mesh);
    const rows = Array.from({ length: contact.length / CONTACT_STRIDE }, (_, i) => contact.subarray(i * CONTACT_STRIDE, (i + 1) * CONTACT_STRIDE));
    expect([contact.length % CONTACT_STRIDE, mesh.length, rows.length]).toEqual([0, MESH_STRIDE, f.station.length]);
    // Each CONTACT column against its drone's card, field by name.
    const read = (r: Float32Array) => ({ id: r[CONTACT.id], contact: r[CONTACT.contact], activity: r[CONTACT.activity], heldOrigin: r[CONTACT.heldOrigin], heldSeq: r[CONTACT.heldSeq], heldKind: r[CONTACT.heldKind], group: r[CONTACT.group], climb: r[CONTACT.climb] });
    const card = (c: StationDroneInfo) => ({
      id: c.id,
      contact: c.contact === 'Heard' ? CONTACT_CODE.heard : CONTACT_CODE.silent,
      activity: ACTIVITY_CODE[c.activity],
      heldOrigin: c.held_track?.origin ?? -1,
      heldSeq: c.held_track?.seq ?? -1,
      heldKind: c.held === null ? HELD_KIND.none : c.held.handover ? HELD_KIND.handover : HELD_KIND.custody,
      group: c.group ?? 0,
      climb: c.relay ? CLIMB_CODE.relay : c.climbed ? CLIMB_CODE.climbed : CLIMB_CODE.none,
    });
    expect(rows.map(read)).toEqual(f.station.map(card));
    // The climb column, read where a drone has climbed (the second run): each row against its card, and the premise that
    // the run holds a relay and drones that are none, so a column read from another place fails.
    const climbed = Float32Array.from(f.climb.contact);
    const climbRows = Array.from({ length: climbed.length / CONTACT_STRIDE }, (_, i) => climbed.subarray(i * CONTACT_STRIDE, (i + 1) * CONTACT_STRIDE));
    expect(climbRows.map(read)).toEqual(f.climb.station.map(card));
    expect([...new Set(climbRows.map((r) => r[CONTACT.climb]))].sort()).toEqual([CLIMB_CODE.none, CLIMB_CODE.relay]);
    expect(f.climb.station.filter((c) => c.relay).map((c) => [c.contact, c.climbed])).toEqual([['Heard', true]]);
    // Each MESH column against a count from the rows and the cards, and the antenna against the world's setting. Every
    // drone of the fleet has been heard, so each has a row and N is the rows' count.
    const silent = f.station.filter((c) => c.contact === 'Silent');
    // What makes a swap of any two columns fail above and here: a silent drone holding a slot, two groups, every pair of
    // CONTACT columns apart in some row, and the MESH row's five values apart. The first two first, so a fixture with no
    // silent drone fails on its premise, not on the longest silence's `Math.max` of none (-Infinity; the final review's F-9).
    expect([silent.some((c) => c.held !== null), mesh[MESH.groupsOut]]).toEqual([true, 2]);
    expect(mesh[MESH.heard]).toBe(rows.filter((r) => r[CONTACT.contact] === CONTACT_CODE.heard).length);
    expect(mesh[MESH.fleet]).toBe(rows.length);
    expect(mesh[MESH.groupsOut]).toBe(new Set(rows.map((r) => r[CONTACT.group]).filter((g) => g > 0)).size);
    expect(mesh[MESH.longestSilent]).toBeCloseTo(Math.max(...silent.map((c) => (f.tick - c.reported_tick) / f.tick_hz)), 5);
    expect(mesh[MESH.antenna]).toBe(f.station_antenna_m);
    const columns = [...Array(CONTACT_STRIDE).keys()];
    expect(columns.flatMap((a) => columns.filter((b) => b > a && rows.every((r) => r[a] === r[b])).map((b) => [a, b]))).toEqual([]);
    expect(new Set(mesh).size).toBe(MESH_STRIDE);
  });
});
