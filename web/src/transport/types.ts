export interface Vec2 {
  e: number;
  n: number;
}

export interface PatrolArea {
  center: Vec2;
  radius: number;
}

/** Mirrors `skein_model::mission::MissionArea`. */
export interface MissionArea {
  name: string;
  priority: number;
  polygon: Vec2[];
}

/** Mirrors `skein_model::msg::OperatorInput` (serde externally tagged JSON). */
export type OperatorInput =
  | { SetPatrolArea: PatrolArea }
  | { AddWatchArea: MissionArea }
  | { SetTrackPriority: { track: TrackId; high: boolean } };

/** White-cell world inputs. Never an operator order or a drone's knowledge. */
export type ExerciseInput = { PlaceJammer: { site: Vec2; power_w: number } } | { LiftJammer: { id: number } };
export type RecordedInput = { tick: number; input: OperatorInput } | { tick: number; exercise: ExerciseInput };

export interface RadioNeighbor { node: number; received_dbm: number; heard_tick: number }
export interface RadioReport { noise_dbm: number | null; measured_tick: number | null; window_start_tick: number | null; jammed: boolean; neighbors: RadioNeighbor[] }
export interface RadioNode extends RadioReport { id: number; deaf: boolean; heard_station: number | null }
/** Station knowledge only; no source sites or true footprints. */
export interface RadioPicture { tick: number; grid: SearchGrid; raised: number[]; nodes: RadioNode[]; links: number[] }
/** Privileged exercise / evaluator data, kept outside the Picture selectors. */
export interface InterferenceTruth {
  tick: number;
  grid: SearchGrid;
  jammers: { id: number; site: Vec2; pos: Vec3; power_w: number; active: boolean; footprint: number[] }[];
}

/** Where a real tile sits on the earth (`tools/terrain/build_tile.py`): its UTM frame and its sources. */
export interface UtmProvenance {
  elevation: string;
  roads: string;
  /** The UTM zone's EPSG code: 326zz, north. */
  epsg: number;
  /** UTM easting and northing of sample (0, 0), m: ENU (e, n) is (easting − this, northing − this). */
  origin_easting: number;
  origin_northing: number;
  center_lat: number;
  center_lon: number;
}

/** A synthetic test world's (`skein_engine::testworld`): made, not measured, with no place on the earth. */
export interface GeneratedProvenance {
  generator: string;
}

/**
 * Where a tile comes from. Only a real tile has a UTM frame; the tile file is read as JSON and never checked, so
 * `utmFrameOf` (ui/mgrs.ts) is how the view asks for one.
 */
export type TileProvenance = UtmProvenance | GeneratedProvenance;

export interface TerrainHeader {
  format: string;
  name: string;
  cols: number;
  rows: number;
  cell_m: number;
  height_scale_m: number;
  height_offset_m: number;
  heights: string;
  /** Where the tile comes from: a real tile's UTM frame, or the generator of a synthetic one. */
  provenance?: TileProvenance;
}

export type RoadClass = 'primary' | 'secondary' | 'local' | 'trail';

export interface RoadsFile {
  format: string;
  nodes: [number, number][];
  edges: { a: number; b: number; class: RoadClass; points: [number, number][] }[];
}

/** One launch group of the fleet (M2 spec §14, D23). */
export interface FleetGroupFile {
  count: number;
  launch_center: Vec2;
  launch_radius: number;
  policy?: 'patrol' | 'custody';
}

export interface ScenarioFile {
  format: string;
  name: string;
  terrain: string;
  roads: string;
  duration_s: number;
  ground_station: Vec2;
  /** One group as an object, or a list. */
  fleet: FleetGroupFile | FleetGroupFile[];
  vehicles: { count: number };
  patrol: PatrolArea;
  /** Mission areas and their priorities; absent means the whole tile at priority 1. */
  areas?: MissionArea[];
  /** Radio channel model (`'radio'` enables propagation/jamming; absent or `'ideal'` is lossless). */
  channel?: 'ideal' | 'radio';
  /**
   * The station's tethered mast (M2 §3.3): its antenna at `height_m` from `up_at_s` on, at 2 m before; absent, no mast. The
   * map shows it once MESH's antenna height reaches it (M2a Task 8).
   */
  mast?: { height_m: number; up_at_s: number };
}

/** Mirrors `skein_model::mission::CellGrid`: the search grid, row by row from the tile's south-west corner. */
export interface SearchGrid {
  cell_m: number;
  cols: number;
  rows: number;
}

/** Mirrors `skein_engine::query::SensorLimits`: what cuts a drone's footprint. */
export interface SensorLimits {
  max_range_m: number;
  min_depression_deg: number;
  /** The line of sight ends this high above the ground: a vehicle's top, m. */
  vehicle_height_m: number;
}

/** Mirrors `skein_engine::evaluator::CustodyRule` (serde externally tagged JSON). */
export type CustodyRule = 'ThreeSigma' | { MaxAge: { max_age_s: number } } | { MaxSigma: { max_sigma_m: number } };

/**
 * Mirrors `skein_engine::query::CustodyView`: the evaluator's custody test, which the Truth lens
 * words. A track holds a vehicle inside its `gate_sigma` gate that passes `rule`.
 */
export interface CustodyView {
  rule: CustodyRule;
  gate_sigma: number;
}

/**
 * Mirrors `skein_engine::query::ViewConfig`: the search grid, sensor limits and custody rule the
 * engine resolved from the scenario and its defaults, so the view restates no engine default.
 */
export interface ViewConfig {
  search: SearchGrid;
  sensor: SensorLimits;
  custody: CustodyView;
  /** A custody option's line-of-sight forecast horizon, s (`CustodyParams::horizon_s`). */
  forecast_s: number;
  /** A track turns stale at this age, s (`sim::TRACK_STALE_S`): the web's one age threshold. */
  stale_after_s: number;
}

export interface SessionInfo extends ViewConfig {
  scenario: ScenarioFile;
  engineVersion: string;
  tickHz: number;
  durationTicks: number;
  drones: number;
  vehicles: number;
  /** The tile: its header, its heights, and the header's URL as the worker resolved it, beside which the context ring lies. */
  terrain: { header: TerrainHeader; heights: Uint16Array; url: string };
  roads: RoadsFile;
  /** Floats per entity in each frame layer, as the engine reports them. */
  frameStrides: Record<string, number>;
}

export interface TrackId {
  origin: number;
  seq: number;
}

/** Mirrors `skein_model::msg::SlotId`. */
export interface SlotId {
  track: TrackId;
  index: number;
}

/**
 * Mirrors `skein_model::view::ClaimRow`: a winning claim as a drone's decision record lists it, its slot under that
 * drone's own name for the track. The claim itself (`skein_model::msg::Claim`) also carries a position, which stays
 * in the auction.
 */
export interface Claim {
  holder: number;
  slot: SlotId | null;
  bid: number;
  tick: number;
}

export type Activity = 'Idle' | 'Patrol' | 'Search' | 'Custody' | 'Handover';

/** Mirrors `skein_model::view::Reason` (serde externally tagged JSON). */
export type Reason =
  | 'None'
  | 'Started'
  | 'ReachedWaypoint'
  | 'NewPatrolArea'
  | 'ReachedCell'
  | 'BetterCell'
  | 'TrackLost'
  | { Won: { slot: SlotId; from: number | null } }
  | { Outbid: { by: number; los_loss_s: number | null } }
  | { HandedOver: { to: number } }
  | { HandoverTimedOut: { to: number } }
  | { LeaseExpired: { slot: SlotId } }
  | { SlotRetired: { slot: SlotId } };

/** Mirrors `skein_model::view::Alternative`. */
export type Alternative =
  | { Hold: { slot: SlotId; priority: number; visibility: number; travel: number; continuity: number; score: number } }
  | {
      Search: {
        cell: number;
        priority: number;
        staleness_s: number | null;
        travel_cost: number;
        penalty: number;
        score: number;
      };
    };

/** Mirrors `skein_model::view::DecisionRecord` (spec §6.7). */
export interface DecisionRecord {
  activity: Activity;
  target: Vec2 | null;
  slot: SlotId | null;
  reason: Reason;
  last_change_tick: number;
  /** Best first: the chosen option, the best slot on another track, the best other cell. */
  alternatives: Alternative[];
  /** Index in `alternatives` of the option the drone is carrying out. */
  chosen: number | null;
  claims: Claim[];
  nis: number | null;
}

export interface Vec3 {
  e: number;
  n: number;
  u: number;
}

/** Mirrors `skein_engine::sim::DroneInfo`. */
export interface DroneInfo {
  id: number;
  /** The tick it answers for: drawn only with a frame at or after it (`answersFor`); cleared on a seek. */
  tick: number;
  pos: Vec3;
  vel: Vec3;
  agl: number;
  record: DecisionRecord;
  command: { goal: Vec2; agl: number; speed: number } | null;
  /** Grid cells its sensor could observe a vehicle at now. */
  footprint: number[];
  /** Each of its own tracks that links to an operator track, with that track's station number (F38). */
  numbers: { track: TrackId; number: number }[];
  /** Its own climb, while climbed (`skein_autonomy::climb::Climb`): the drone's own state, as its record is. */
  climb?: Climb | null;
  /** Whether it is its team's relay by its own rule. */
  relay?: boolean;
  /** The teammates it heard within the last 5 s. */
  teammates?: number;
}

/** Mirrors `skein_engine::query::ViewTrack`. */
export interface ViewTrack {
  id: TrackId;
  e: number;
  n: number;
  ve: number;
  vn: number;
  cee: number;
  cen: number;
  cnn: number;
  age_s: number;
  confirmed: boolean;
}

/**
 * Mirrors `skein_model::mission::MissionIntent`: the operator's intent as the ground station
 * relays it (spec §7.5), watch areas added on top of the scenario's and tracks set to high
 * priority. Every change raises `version`.
 */
export interface MissionIntent {
  version: number;
  /** Priority watch areas the operator drew, in the order drawn. */
  areas: MissionArea[];
  /** Tracks the operator set to high priority, in identity order. */
  high: TrackId[];
  /** The tick of the station's latest copy under this version (D21): a rename moves it, never the version. */
  refresh_tick: number;
}

/** Mirrors `skein_engine::query::DroneView`: what one drone knows (spec §7.3). */
export interface DroneView {
  id: number;
  tick: number;
  pos: Vec3;
  vel: Vec3;
  /** What it is doing, from its own decision record at `tick`, as its claims are. */
  activity: Activity;
  tracks: ViewTrack[];
  claims: Claim[];
  intent_version: number;
  /** The drone's own copy of the operator's intent, never the station's; empty when it keeps none. */
  intent: MissionIntent;
  radio?: RadioReport | null;
  deaf?: boolean;
  heard_station?: number | null;
  /** Its own climb (`skein_autonomy::climb::Climb`): when, its rank among those not yet climbed, the drones it heard then; null while not climbed. */
  climb?: Climb | null;
  /** Whether it is its team's relay by its own rule: climbed, hearing a teammate, named by a station heartbeat in the last 10 s. */
  relay?: boolean;
  /** The teammates it heard within the last 5 s. */
  teammates?: number;
}

/**
 * Mirrors `skein_autonomy::climb::Climb`: a drone's own record of its climb (M2 spec §7.4). `tick`, when; `rank`, how many
 * of the drones it heard had climbed already; `heard`, the drones it heard then, itself among them.
 */
export interface Climb {
  tick: number;
  rank: number;
  heard: number;
}

/** Mirrors `skein_model::msg::Held`: the slot a drone reports holding or handing over, and its own estimate of the track. */
export interface Held {
  slot: SlotId;
  pos: Vec2;
  handover: boolean;
}

/** Mirrors `skein_engine::query::StationDroneInfo`: what the station last heard from a drone (M2 §9, D12). Picture. */
export interface StationDroneInfo {
  id: number;
  /** The tick it answers for (`answersFor`); `reported_tick`, its last heartbeat's sent tick, from which `last 0:42` runs. */
  tick: number;
  reported_tick: number;
  contact: 'Heard' | 'Silent';
  group: number | null;
  /** As reported, not dead-reckoned. */
  pos: Vec3;
  vel: Vec3;
  /** Where the station draws it: `pos` dead-reckoned for at most the contact time, then held. */
  picture_pos: Vec3;
  activity: Activity;
  held: Held | null;
  /** The operator track `held` matches, while heard; null while silent. */
  held_track: TrackId | null;
  heard_station: number | null;
  /** The cells its sensor could observe from `picture_pos`. */
  footprint: number[];
  radio: RadioReport | null;
  deaf: boolean;
  /** Its last heartbeat reported it climbed. */
  climbed: boolean;
  /** Besides, the station hears it and the station's own radio lists it: the relay, by the station's reading (CONTACT's `climb`). */
  relay: boolean;
}

/** A drone's view and its coverage grid: seconds since each cell was observed (65535: never). */
export interface DroneViewResult {
  view: DroneView;
  coverage: Uint16Array;
}

/** Where and when a track was last measured (`skein_autonomy::ledger::LastMeasured`): a lost track's mark stands there. */
export interface LastMeasuredAt {
  e: number;
  n: number;
  tick: number;
}

/** The nearest other operator track a dropped one lay beside at its last measurement: a likely duplicate (notes §3.1). */
export interface DropNeighbor {
  number: number;
  distance_m: number;
}

/** Mirrors `skein_engine::sim::EventKind` (serde externally tagged JSON). */
export type SimEventKind =
  | { OperatorInput: OperatorInput }
  /** Viewer-authored mark from the input log, never a scripted source window. */
  | { ExerciseInput: ExerciseInput }
  | { ClearanceGuard: { drone: number } }
  | { TrackConfirmed: { track: TrackId; number: number } }
  /** `last_measured` is where and when the dropped track was last measured; `neighbor` the likely duplicate, if any. */
  | { TrackDropped: { track: TrackId; number: number; last_measured: LastMeasuredAt; neighbor: DropNeighbor | null } }
  /** `number` is the survivor's station number at the end of the step; `retired` the number a merge retired. */
  | { TrackRenamed: { old: TrackId; new: TrackId; number: number; retired: number | null } }
  /** `number` is `track`'s station number; null when the drone's own track links to no operator track. */
  | { Custody: { drone: number; track: TrackId; from: number | null; number: number | null } }
  /** A numbered track's custody fell below its slots or entered below them: `held` custodians (0: unheld) of `slots`. */
  | { CustodyShort: { track: TrackId; number: number; held: number; slots: number } }
  /** Its custody reached its slots again. */
  | { CustodyMet: { track: TrackId; number: number } }
  /** Its age reached `ViewConfig.stale_after_s`. */
  | { TrackStale: { track: TrackId; number: number } }
  /** A measurement brought its age back under `ViewConfig.stale_after_s`. */
  | { TrackFresh: { track: TrackId; number: number } }
  /** The station stopped hearing `drone`: its newest heartbeat, sent at tick `last`, passed the contact time. */
  | { ContactLost: { drone: number; last: number } }
  /** The station hears `drone` again; `last` is the sent tick of its heartbeat before the silence. */
  | { ContactRegained: { drone: number; last: number } }
  /** Station-observed onset/clear, with no emitter information. */
  | { DegradedCustodian: { drone: number; active: boolean } }
  | { InterferenceMeasured: { drone: number; e: number; n: number } }
  /**
   * `received` of the scenario's `fleet` drones last reported holding intent version `version` or a later one
   * (`Sim::receipt`): logged on the tick the station makes the version and on each tick the count moves.
   */
  | { IntentReceipt: { version: number; received: number; fleet: number } };

/** Mirrors `skein_engine::sim::Event`: what the timeline shows (spec §7.5). */
export interface SimEvent {
  tick: number;
  kind: SimEventKind;
}

/** Where the worker's timeline stands and what its snapshots hold (the `memory` query). */
export interface WorkerMemory {
  /** The engine's tick. */
  tick: number;
  /** The latest tick simulated on the timeline. */
  horizon: number;
  /** The latest tick the look-ahead has simulated, or the horizon if it is behind it. */
  reach: number;
  snapshots: number;
  /** Actual retained snapshot buffer bytes after private worker packing, not the raw engine size. */
  snapshotBytes: number;
  /** What the snapshots may take before they are thinned (`snapshotBudget`), bytes. */
  budgetBytes: number;
  /** The WebAssembly memory both engines (playhead and look-ahead) live in, bytes. */
  wasmBytes: number;
}

/**
 * One resource the worker fetched (the `resources` query): its URL, the bytes the visit transferred for it (0 from the
 * cache), its body's encoded bytes (more than 0 for one from the cache), and when it began, ms on the clock the page and the
 * worker share (`performance.timeOrigin` plus its start).
 */
export interface WorkerResource {
  name: string;
  transferSize: number;
  encodedBodySize: number;
  startTime: number;
}

export interface QueryResults {
  interferenceTruth: InterferenceTruth;
  inputLog: RecordedInput[];
  drone: DroneInfo | null;
  view: DroneViewResult | null;
  /** Debug: hex state digest at the current tick (the query's `id` is ignored). */
  digest: string;
  /** Debug and the §8.2 probe: the worker's timeline and snapshot memory (`id` is ignored). */
  memory: WorkerMemory;
  /**
   * The §8.2 probe's cold load (E15): the worker's own fetches, which the page's resource timing never sees (the WASM, the
   * scenario, the tile and the roads load in the worker), as its resource timing lists them (`id` is ignored).
   */
  resources: WorkerResource[];
  /** What the station last heard from drone `id` (`WasmSim.stationDroneJson`); null for a drone it has never heard. */
  station: StationDroneInfo | null;
}

export type QueryKind = keyof QueryResults;

/**
 * What a starting session is doing, in order: loading the engine (WASM), fetching the scenario,
 * terrain and roads, and building the simulation. The loading screen names the current one.
 */
export type LoadStage = 'engine' | 'files' | 'simulation';

/** The single seam between the UI and a simulation (spec §4.3). */
export interface SimTransport {
  /** Start a session; `onStage` hears each stage of the start as it begins. */
  start(scenarioUrl: string, seed: bigint, onStage?: (stage: LoadStage) => void, inputs?: RecordedInput[], checkpointUrl?: string): Promise<SessionInfo>;
  /** Queue an input for the next tick and record it; resolves to that tick. */
  send(input: OperatorInput): Promise<number>;
  inject(exercise: ExerciseInput): Promise<number>;
  onFrame(cb: (frame: import('./frame').Frame) => void): () => void;
  /** The whole event log, sent when a branch at `tick` discarded the events after it. */
  onEventsReset(cb: (events: SimEvent[], tick: number) => void): () => void;
  onError(cb: (message: string) => void): () => void;
  /** A notice that is not fatal: the session goes on (the worker's look-ahead stopped, say). */
  onNotice(cb: (message: string) => void): () => void;
  query<K extends QueryKind>(kind: K, id: number): Promise<QueryResults[K]>;
  seek(tick: number): Promise<void>;
  setRate(ticksPerSecond: number): void;
  dispose(): void;
}
