import type {
  Activity,
  Alternative,
  Claim,
  CustodyRule,
  DecisionRecord,
  DropNeighbor,
  DroneInfo,
  DroneView,
  LastMeasuredAt,
  MissionArea,
  MissionIntent,
  OperatorInput,
  Reason,
  SimEvent,
  SimEventKind,
  SlotId,
  StationDroneInfo,
  TrackId,
  Vec2,
  Vec3,
  ViewConfig,
  ViewTrack,
  RadioReport,
  RadioPicture,
  InterferenceTruth,
  ExerciseInput,
} from './types';

/*
 * Runtime checks of what the engine sends across the WASM boundary, against the TypeScript
 * mirror of its types. A drift between the two fails here with the field's path instead of
 * rendering nonsense; `contract.test.ts` runs every decoder over the Rust-generated fixtures.
 */

type Json = Record<string, unknown>;

function fail(path: string, want: string, got: unknown): never {
  throw new Error(`engine contract: ${path} should be ${want}, found ${JSON.stringify(got)}`);
}

function obj(v: unknown, path: string): Json {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'an object', v);
  return v as Json;
}

function num(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'a finite number', v);
  return v;
}

function str(v: unknown, path: string): string {
  if (typeof v !== 'string') fail(path, 'a string', v);
  return v;
}

function bool(v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') fail(path, 'a boolean', v);
  return v;
}

function arr<T>(v: unknown, path: string, item: (x: unknown, p: string) => T): T[] {
  if (!Array.isArray(v)) fail(path, 'an array', v);
  return v.map((x, i) => item(x, `${path}[${i}]`));
}

function opt<T>(v: unknown, path: string, item: (x: unknown, p: string) => T): T | null {
  return v === null ? null : item(v, path);
}

/** An externally tagged enum value: a unit variant's name, or `{ Variant: payload }`. */
function variant(v: unknown, path: string): [string, unknown] {
  if (typeof v === 'string') return [v, undefined];
  const o = obj(v, path);
  const keys = Object.keys(o);
  if (keys.length !== 1) fail(path, 'one enum variant', v);
  return [keys[0], o[keys[0]]];
}

const vec2 = (v: unknown, p: string): Vec2 => {
  const o = obj(v, p);
  return { e: num(o.e, `${p}.e`), n: num(o.n, `${p}.n`) };
};

const vec3 = (v: unknown, p: string): Vec3 => {
  const o = obj(v, p);
  return { e: num(o.e, `${p}.e`), n: num(o.n, `${p}.n`), u: num(o.u, `${p}.u`) };
};

export const trackId = (v: unknown, p: string): TrackId => {
  const o = obj(v, p);
  return { origin: num(o.origin, `${p}.origin`), seq: num(o.seq, `${p}.seq`) };
};

const slotId = (v: unknown, p: string): SlotId => {
  const o = obj(v, p);
  return { track: trackId(o.track, `${p}.track`), index: num(o.index, `${p}.index`) };
};

const claim = (v: unknown, p: string): Claim => {
  const o = obj(v, p);
  return {
    holder: num(o.holder, `${p}.holder`),
    slot: opt(o.slot, `${p}.slot`, slotId),
    bid: num(o.bid, `${p}.bid`),
    tick: num(o.tick, `${p}.tick`),
  };
};

const missionArea = (v: unknown, p: string): MissionArea => {
  const o = obj(v, p);
  return {
    name: str(o.name, `${p}.name`),
    priority: num(o.priority, `${p}.priority`),
    polygon: arr(o.polygon, `${p}.polygon`, vec2),
  };
};

const missionIntent = (v: unknown, p: string): MissionIntent => {
  const o = obj(v, p);
  return {
    version: num(o.version, `${p}.version`),
    areas: arr(o.areas, `${p}.areas`, missionArea),
    high: arr(o.high, `${p}.high`, trackId),
    refresh_tick: num(o.refresh_tick, `${p}.refresh_tick`),
  };
};

/** Every `Reason` variant, in the Rust declaration order. */
export const REASONS = [
  'None',
  'Started',
  'ReachedWaypoint',
  'NewPatrolArea',
  'ReachedCell',
  'BetterCell',
  'Won',
  'Outbid',
  'HandedOver',
  'HandoverTimedOut',
  'LeaseExpired',
  'TrackLost',
  'SlotRetired',
] as const;

export function decodeReason(v: unknown, p = 'reason'): Reason {
  const [name, body] = variant(v, p);
  const b = () => obj(body, `${p}.${name}`);
  switch (name) {
    case 'None':
    case 'Started':
    case 'ReachedWaypoint':
    case 'NewPatrolArea':
    case 'ReachedCell':
    case 'BetterCell':
    case 'TrackLost':
      if (body !== undefined) fail(p, `the unit variant ${name}`, v);
      return name;
    case 'Won':
      return { Won: { slot: slotId(b().slot, `${p}.Won.slot`), from: opt(b().from, `${p}.Won.from`, num) } };
    case 'Outbid':
      return {
        Outbid: { by: num(b().by, `${p}.Outbid.by`), los_loss_s: opt(b().los_loss_s, `${p}.Outbid.los_loss_s`, num) },
      };
    case 'HandedOver':
      return { HandedOver: { to: num(b().to, `${p}.HandedOver.to`) } };
    case 'HandoverTimedOut':
      return { HandoverTimedOut: { to: num(b().to, `${p}.HandoverTimedOut.to`) } };
    case 'LeaseExpired':
      return { LeaseExpired: { slot: slotId(b().slot, `${p}.LeaseExpired.slot`) } };
    case 'SlotRetired':
      return { SlotRetired: { slot: slotId(b().slot, `${p}.SlotRetired.slot`) } };
    default:
      return fail(p, `one of ${REASONS.join(', ')}`, v);
  }
}

/** Every `Alternative` variant, in the Rust declaration order. */
export const ALTERNATIVES = ['Hold', 'Search'] as const;

export function decodeAlternative(v: unknown, p = 'alternative'): Alternative {
  const [name, body] = variant(v, p);
  if (name !== 'Hold' && name !== 'Search') return fail(p, `one of ${ALTERNATIVES.join(', ')}`, v);
  const o = obj(body, `${p}.${name}`);
  const f = (k: string) => num(o[k], `${p}.${name}.${k}`);
  if (name === 'Hold') {
    return {
      Hold: {
        slot: slotId(o.slot, `${p}.Hold.slot`),
        priority: f('priority'),
        visibility: f('visibility'),
        travel: f('travel'),
        continuity: f('continuity'),
        score: f('score'),
      },
    };
  }
  return {
    Search: {
      cell: f('cell'),
      priority: f('priority'),
      staleness_s: opt(o.staleness_s, `${p}.Search.staleness_s`, num),
      travel_cost: f('travel_cost'),
      penalty: f('penalty'),
      score: f('score'),
    },
  };
}

/** Every `Activity` variant, in the Rust declaration order. */
export const ACTIVITIES = ['Idle', 'Patrol', 'Search', 'Custody', 'Handover'] as const;

export function decodeActivity(v: unknown, p = 'activity'): Activity {
  const name = str(v, p);
  if (!(ACTIVITIES as readonly string[]).includes(name)) fail(p, `one of ${ACTIVITIES.join(', ')}`, v);
  return name as Activity;
}

function record(v: unknown, p: string): DecisionRecord {
  const o = obj(v, p);
  const activity = decodeActivity(o.activity, `${p}.activity`);
  const alternatives = arr(o.alternatives, `${p}.alternatives`, decodeAlternative);
  const chosen = opt(o.chosen, `${p}.chosen`, num);
  if (chosen !== null && chosen >= alternatives.length) fail(`${p}.chosen`, 'an index into alternatives', chosen);
  return {
    activity,
    target: opt(o.target, `${p}.target`, vec2),
    slot: opt(o.slot, `${p}.slot`, slotId),
    reason: decodeReason(o.reason, `${p}.reason`),
    last_change_tick: num(o.last_change_tick, `${p}.last_change_tick`),
    alternatives,
    chosen,
    claims: arr(o.claims, `${p}.claims`, claim),
    nis: opt(o.nis, `${p}.nis`, num),
  };
}

/** A drone's own record of its climb (`Climb`): the drone query's and the drone view's. */
const climb = (v: unknown, p: string) => {
  const c = obj(v, p);
  return { tick: num(c.tick, `${p}.tick`), rank: num(c.rank, `${p}.rank`), heard: num(c.heard, `${p}.heard`) };
};

export function decodeDroneInfo(v: unknown, p = 'drone'): DroneInfo {
  const o = obj(v, p);
  const c = opt(o.command, `${p}.command`, (x, q) => {
    const m = obj(x, q);
    return { goal: vec2(m.goal, `${q}.goal`), agl: num(m.agl, `${q}.agl`), speed: num(m.speed, `${q}.speed`) };
  });
  return {
    id: num(o.id, `${p}.id`),
    tick: num(o.tick, `${p}.tick`),
    pos: vec3(o.pos, `${p}.pos`),
    vel: vec3(o.vel, `${p}.vel`),
    agl: num(o.agl, `${p}.agl`),
    record: record(o.record, `${p}.record`),
    command: c,
    footprint: arr(o.footprint, `${p}.footprint`, num),
    numbers: arr(o.numbers, `${p}.numbers`, (x, q) => {
      const n = obj(x, q);
      return { track: trackId(n.track, `${q}.track`), number: num(n.number, `${q}.number`) };
    }),
    climb: opt(o.climb, `${p}.climb`, climb),
    relay: bool(o.relay, `${p}.relay`),
    teammates: num(o.teammates, `${p}.teammates`),
  };
}

const viewTrack = (v: unknown, p: string): ViewTrack => {
  const o = obj(v, p);
  const f = (k: string) => num(o[k], `${p}.${k}`);
  return {
    id: trackId(o.id, `${p}.id`),
    e: f('e'),
    n: f('n'),
    ve: f('ve'),
    vn: f('vn'),
    cee: f('cee'),
    cen: f('cen'),
    cnn: f('cnn'),
    age_s: f('age_s'),
    confirmed: bool(o.confirmed, `${p}.confirmed`),
  };
};

export function decodeDroneView(v: unknown, p = 'view'): DroneView {
  const o = obj(v, p);
  return {
    id: num(o.id, `${p}.id`),
    tick: num(o.tick, `${p}.tick`),
    pos: vec3(o.pos, `${p}.pos`),
    vel: vec3(o.vel, `${p}.vel`),
    activity: decodeActivity(o.activity, `${p}.activity`),
    tracks: arr(o.tracks, `${p}.tracks`, viewTrack),
    claims: arr(o.claims, `${p}.claims`, claim),
    intent_version: num(o.intent_version, `${p}.intent_version`),
    intent: missionIntent(o.intent, `${p}.intent`),
    radio: opt(o.radio, `${p}.radio`, decodeRadioReport),
    deaf: bool(o.deaf, `${p}.deaf`),
    heard_station: opt(o.heard_station, `${p}.heard_station`, num),
    climb: opt(o.climb, `${p}.climb`, climb),
    relay: bool(o.relay, `${p}.relay`),
    teammates: num(o.teammates, `${p}.teammates`),
  };
}

/** What the station last heard from a drone (`WasmSim.stationDroneJson`): the station card. */
export function decodeStationDrone(v: unknown, p = 'station'): StationDroneInfo {
  const o = obj(v, p);
  const contact = str(o.contact, `${p}.contact`);
  if (contact !== 'Heard' && contact !== 'Silent') fail(`${p}.contact`, '"Heard" or "Silent"', contact);
  return {
    id: num(o.id, `${p}.id`),
    tick: num(o.tick, `${p}.tick`),
    reported_tick: num(o.reported_tick, `${p}.reported_tick`),
    contact,
    group: opt(o.group, `${p}.group`, num),
    pos: vec3(o.pos, `${p}.pos`),
    vel: vec3(o.vel, `${p}.vel`),
    picture_pos: vec3(o.picture_pos, `${p}.picture_pos`),
    activity: decodeActivity(o.activity, `${p}.activity`),
    held: opt(o.held, `${p}.held`, (x, q) => {
      const h = obj(x, q);
      return { slot: slotId(h.slot, `${q}.slot`), pos: vec2(h.pos, `${q}.pos`), handover: bool(h.handover, `${q}.handover`) };
    }),
    held_track: opt(o.held_track, `${p}.held_track`, trackId),
    heard_station: opt(o.heard_station, `${p}.heard_station`, num),
    footprint: arr(o.footprint, `${p}.footprint`, num),
    radio: opt(o.radio, `${p}.radio`, decodeRadioReport),
    deaf: bool(o.deaf, `${p}.deaf`),
    climbed: bool(o.climbed, `${p}.climbed`),
    relay: bool(o.relay, `${p}.relay`),
  };
}

/** Every `OperatorInput` variant, in the Rust declaration order. */
export const INPUTS = ['SetPatrolArea', 'AddWatchArea', 'SetTrackPriority'] as const;

export function decodeInput(v: unknown, p = 'input'): OperatorInput {
  const [name, body] = variant(v, p);
  const o = obj(body, `${p}.${name}`);
  switch (name) {
    case 'SetPatrolArea':
      return {
        SetPatrolArea: { center: vec2(o.center, `${p}.${name}.center`), radius: num(o.radius, `${p}.${name}.radius`) },
      };
    case 'AddWatchArea':
      return { AddWatchArea: missionArea(o, `${p}.${name}`) };
    case 'SetTrackPriority':
      return {
        SetTrackPriority: { track: trackId(o.track, `${p}.${name}.track`), high: bool(o.high, `${p}.${name}.high`) },
      };
    default:
      return fail(p, `one of ${INPUTS.join(', ')}`, v);
  }
}

/** Every `EventKind` variant, in the Rust declaration order. */
export const EVENT_KINDS = [
  'OperatorInput',
  'ClearanceGuard',
  'TrackConfirmed',
  'TrackDropped',
  'TrackRenamed',
  'Custody',
  'CustodyShort',
  'CustodyMet',
  'TrackStale',
  'TrackFresh',
  'ContactLost',
  'ContactRegained',
  'DegradedCustodian',
  'InterferenceMeasured',
  'IntentReceipt',
] as const;

const lastMeasured = (v: unknown, p: string): LastMeasuredAt => {
  const o = obj(v, p);
  return { e: num(o.e, `${p}.e`), n: num(o.n, `${p}.n`), tick: num(o.tick, `${p}.tick`) };
};

const dropNeighbor = (v: unknown, p: string): DropNeighbor => {
  const o = obj(v, p);
  return { number: num(o.number, `${p}.number`), distance_m: num(o.distance_m, `${p}.distance_m`) };
};

function eventKind(v: unknown, p: string): SimEventKind {
  const [name, body] = variant(v, p);
  if (name === 'ExerciseInput') return { ExerciseInput: decodeExercise(body, `${p}.ExerciseInput`) };
  if (name === 'OperatorInput') return { OperatorInput: decodeInput(body, `${p}.OperatorInput`) };
  const o = obj(body, `${p}.${name}`);
  const track = (k: string) => trackId(o[k], `${p}.${name}.${k}`);
  switch (name) {
    case 'ClearanceGuard':
      return { ClearanceGuard: { drone: num(o.drone, `${p}.${name}.drone`) } };
    case 'TrackConfirmed':
      return { TrackConfirmed: { track: track('track'), number: num(o.number, `${p}.${name}.number`) } };
    case 'TrackDropped':
      return {
        TrackDropped: {
          track: track('track'),
          number: num(o.number, `${p}.${name}.number`),
          last_measured: lastMeasured(o.last_measured, `${p}.${name}.last_measured`),
          neighbor: opt(o.neighbor, `${p}.${name}.neighbor`, dropNeighbor),
        },
      };
    case 'TrackRenamed':
      return {
        TrackRenamed: {
          old: track('old'),
          new: track('new'),
          number: num(o.number, `${p}.${name}.number`),
          retired: opt(o.retired, `${p}.${name}.retired`, num),
        },
      };
    case 'Custody':
      return {
        Custody: {
          drone: num(o.drone, `${p}.${name}.drone`),
          track: track('track'),
          from: opt(o.from, `${p}.${name}.from`, num),
          number: opt(o.number, `${p}.${name}.number`, num),
        },
      };
    case 'CustodyShort':
      return {
        CustodyShort: {
          track: track('track'),
          number: num(o.number, `${p}.${name}.number`),
          held: num(o.held, `${p}.${name}.held`),
          slots: num(o.slots, `${p}.${name}.slots`),
        },
      };
    case 'CustodyMet':
      return { CustodyMet: { track: track('track'), number: num(o.number, `${p}.${name}.number`) } };
    case 'TrackStale':
      return { TrackStale: { track: track('track'), number: num(o.number, `${p}.${name}.number`) } };
    case 'TrackFresh':
      return { TrackFresh: { track: track('track'), number: num(o.number, `${p}.${name}.number`) } };
    case 'ContactLost':
      return { ContactLost: { drone: num(o.drone, `${p}.${name}.drone`), last: num(o.last, `${p}.${name}.last`) } };
    case 'DegradedCustodian':
      return { DegradedCustodian: { drone: num(o.drone, `${p}.${name}.drone`), active: bool(o.active, `${p}.${name}.active`) } };
    case 'InterferenceMeasured':
      return { InterferenceMeasured: { drone: num(o.drone, `${p}.${name}.drone`), e: num(o.e, `${p}.${name}.e`), n: num(o.n, `${p}.${name}.n`) } };
    case 'ContactRegained':
      return { ContactRegained: { drone: num(o.drone, `${p}.${name}.drone`), last: num(o.last, `${p}.${name}.last`) } };
    case 'IntentReceipt':
      return { IntentReceipt: { version: num(o.version, `${p}.${name}.version`), received: num(o.received, `${p}.${name}.received`), fleet: num(o.fleet, `${p}.${name}.fleet`) } };
    default:
      return fail(p, `one of ${EVENT_KINDS.join(', ')}`, v);
  }
}

export function decodeEvents(v: unknown, p = 'events'): SimEvent[] {
  return arr(v, p, (x, q) => {
    const o = obj(x, q);
    return { tick: num(o.tick, `${q}.tick`), kind: eventKind(o.kind, `${q}.kind`) };
  });
}

/** Every `CustodyRule` variant, in the Rust declaration order. */
export const CUSTODY_RULES = ['ThreeSigma', 'MaxAge', 'MaxSigma'] as const;

export function decodeCustodyRule(v: unknown, p = 'rule'): CustodyRule {
  const [name, body] = variant(v, p);
  switch (name) {
    case 'ThreeSigma':
      if (body !== undefined) fail(p, 'the unit variant ThreeSigma', v);
      return name;
    case 'MaxAge':
      return { MaxAge: { max_age_s: num(obj(body, `${p}.MaxAge`).max_age_s, `${p}.MaxAge.max_age_s`) } };
    case 'MaxSigma':
      return { MaxSigma: { max_sigma_m: num(obj(body, `${p}.MaxSigma`).max_sigma_m, `${p}.MaxSigma.max_sigma_m`) } };
    default:
      return fail(p, `one of ${CUSTODY_RULES.join(', ')}`, v);
  }
}

/** The session's resolved search grid, sensor limits and custody rule (`WasmSim.viewConfigJson`). */
export function decodeViewConfig(v: unknown, p = 'config'): ViewConfig {
  const o = obj(v, p);
  const search = obj(o.search, `${p}.search`);
  const sensor = obj(o.sensor, `${p}.sensor`);
  const custody = obj(o.custody, `${p}.custody`);
  return {
    search: {
      cell_m: num(search.cell_m, `${p}.search.cell_m`),
      cols: num(search.cols, `${p}.search.cols`),
      rows: num(search.rows, `${p}.search.rows`),
    },
    sensor: {
      max_range_m: num(sensor.max_range_m, `${p}.sensor.max_range_m`),
      min_depression_deg: num(sensor.min_depression_deg, `${p}.sensor.min_depression_deg`),
      vehicle_height_m: num(sensor.vehicle_height_m, `${p}.sensor.vehicle_height_m`),
    },
    custody: {
      rule: decodeCustodyRule(custody.rule, `${p}.custody.rule`),
      gate_sigma: num(custody.gate_sigma, `${p}.custody.gate_sigma`),
    },
    forecast_s: num(o.forecast_s, `${p}.forecast_s`),
    stale_after_s: num(o.stale_after_s, `${p}.stale_after_s`),
  };
}

export function decodeExercise(v: unknown, p = 'exercise'): ExerciseInput {
  const [name, body] = variant(v, p);
  const o = obj(body, p);
  if (name === 'PlaceJammer') return { PlaceJammer: {site: vec2(o.site, `${p}.site`), power_w: num(o.power_w, `${p}.power_w`)} };
  if (name === 'LiftJammer') return { LiftJammer: {id: num(o.id, `${p}.id`)} };
  return fail(p, 'PlaceJammer or LiftJammer', v);
}

export function decodeRadioReport(v: unknown, p = 'radio'): RadioReport {
  const o = obj(v, p);
  return {noise_dbm: opt(o.noise_dbm, `${p}.noise_dbm`, num), measured_tick: opt(o.measured_tick, `${p}.measured_tick`, num), window_start_tick: opt(o.window_start_tick, `${p}.window_start_tick`, num),
    jammed: bool(o.jammed, `${p}.jammed`), neighbors: arr(o.neighbors, `${p}.neighbors`, (v,q) => {
      const n = obj(v,q); return {node: num(n.node, `${q}.node`), received_dbm: num(n.received_dbm, `${q}.received_dbm`), heard_tick: num(n.heard_tick, `${q}.heard_tick`)};
    })};
}

function decodeGrid(v: unknown, p: string) {
  const o = obj(v,p); return {cell_m: num(o.cell_m, `${p}.cell_m`), cols: num(o.cols, `${p}.cols`), rows: num(o.rows, `${p}.rows`)};
}

export function decodeRadioPicture(v: unknown, p = 'radioPicture'): RadioPicture {
  const o = obj(v,p);
  return {tick: num(o.tick, `${p}.tick`), grid: decodeGrid(o.grid, `${p}.grid`), raised: arr(o.raised, `${p}.raised`, num),
    links: arr(o.links, `${p}.links`, num), nodes: arr(o.nodes, `${p}.nodes`, (v,q) => {
      const n = obj(v,q); return {...decodeRadioReport(v,q), id: num(n.id, `${q}.id`), deaf: bool(n.deaf, `${q}.deaf`), heard_station: opt(n.heard_station, `${q}.heard_station`, num)};
    })};
}

export function decodeInterferenceTruth(v: unknown, p = 'interferenceTruth'): InterferenceTruth {
  const o = obj(v,p);
  return {tick: num(o.tick, `${p}.tick`), grid: decodeGrid(o.grid, `${p}.grid`), jammers: arr(o.jammers, `${p}.jammers`, (v,q) => {
    const j = obj(v,q); return {id: num(j.id, `${q}.id`), site: vec2(j.site, `${q}.site`), pos: vec3(j.pos, `${q}.pos`),
      power_w: num(j.power_w, `${q}.power_w`), active: bool(j.active, `${q}.active`), footprint: arr(j.footprint, `${q}.footprint`, num)};
  })};
}
