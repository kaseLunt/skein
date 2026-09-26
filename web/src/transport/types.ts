export interface Vec2 {
  e: number;
  n: number;
}

export interface PatrolArea {
  center: Vec2;
  radius: number;
}

/** Mirrors `skein_model::msg::OperatorInput` (serde externally tagged JSON). */
export type OperatorInput = { SetPatrolArea: PatrolArea };

export interface TerrainHeader {
  format: string;
  name: string;
  cols: number;
  rows: number;
  cell_m: number;
  height_scale_m: number;
  height_offset_m: number;
  heights: string;
}

export type RoadClass = 'primary' | 'secondary' | 'local' | 'trail';

export interface RoadsFile {
  format: string;
  nodes: [number, number][];
  edges: { a: number; b: number; class: RoadClass; points: [number, number][] }[];
}

export interface ScenarioFile {
  format: string;
  name: string;
  terrain: string;
  roads: string;
  duration_s: number;
  ground_station: Vec2;
  fleet: { count: number; launch_center: Vec2; launch_radius: number };
  vehicles: { count: number };
  patrol: PatrolArea;
}

export interface SessionInfo {
  scenario: ScenarioFile;
  engineVersion: string;
  tickHz: number;
  durationTicks: number;
  drones: number;
  vehicles: number;
  terrain: { header: TerrainHeader; heights: Uint16Array };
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

/** Mirrors `skein_model::msg::Claim`. */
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
  alternatives: Alternative[];
  claims: Claim[];
  nis: number | null;
}

export interface DroneInfo {
  id: number;
  pos: { e: number; n: number; u: number };
  vel: { e: number; n: number; u: number };
  record: DecisionRecord;
  command: { goal: Vec2; agl: number; speed: number } | null;
}

export interface QueryResults {
  drone: DroneInfo | null;
  /** Debug: hex state digest at the current tick (the query's `id` is ignored). */
  digest: string;
}

export type QueryKind = keyof QueryResults;

/** The single seam between the UI and a simulation (spec §4.3). */
export interface SimTransport {
  start(scenarioUrl: string, seed: bigint): Promise<SessionInfo>;
  send(input: OperatorInput): void;
  onFrame(cb: (frame: import('./frame').Frame) => void): () => void;
  onError(cb: (message: string) => void): () => void;
  query<K extends QueryKind>(kind: K, id: number): Promise<QueryResults[K]>;
  seek(tick: number): Promise<void>;
  setRate(ticksPerSecond: number): void;
  dispose(): void;
}
