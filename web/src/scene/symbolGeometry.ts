import type { DroneState } from '../transport/frame';
import { LINE_PX } from './lineWidths';

/**
 * The operator view's symbols (spec §7.2, §9 rule 2), hand-built to MIL-STD-2525D's frames (Table I; rulings 1, 2):
 * affiliation by frame shape (friend air, unknown ground, friend installation), state by fill and modifiers, never by the
 * stroke. Each symbol is drawn in a `BOX_PX` square of CSS pixels, centered, as plain shapes this module describes and
 * `symbolAtlas.ts` rasterizes; each entity symbol carries its SIDC (`SIDC`), and `symbolGeometry.test.ts` reads the frame
 * from the geometry and checks it against the code, its size and its stroke widths, without a browser.
 */

/** Every symbol cell is this many CSS pixels square (ruling 1): room for the 10 px badges at the frames' top corners. */
export const BOX_PX = 48;
/** Frame strokes, CSS px. */
export const STROKE_PX = LINE_PX.symbolStroke;
/** The dark halo around every frame, beyond the stroke, CSS px. */
export const HALO_PX = LINE_PX.symbolHalo;

const C = BOX_PX / 2;

/** The friend-air arch (2525D Table I; ruling 1): a semicircle of this radius on two legs, 14 × 17 px, open at its base. */
const ARCH_R = 7;
/** How far above the anchor the arc's center stands, CSS px. */
const ARCH_ARC_UP_PX = 1.5;
/** How far below the anchor the legs end, at the open base the stalk leaves by (2525D Appendix K's marker post), CSS px. */
export const ARCH_BASE_PX = 8.5;
/** The radius of the dot that marks the ground under a drone, CSS px. */
const FOOT_RADIUS_PX = 2;
/** How far a symbol's halo reaches past the center line of its stroke, CSS px. */
const HALO_REACH_PX = STROKE_PX / 2 + HALO_PX;
/** Clear ground between a drone's frame and its foot, halo to halo, CSS px. */
const FOOT_GAP_PX = 5;
/**
 * A drone's foot is drawn only where its stalk is at least this long on screen, px: the arch's halo reaches
 * `ARCH_BASE_PX + HALO_REACH_PX` below the anchor, the foot's halo `FOOT_RADIUS_PX + HALO_REACH_PX` around the foot, and
 * `FOOT_GAP_PX` of ground lies between. Shorter, the foot would touch the frame, or sit inside it looking straight down
 * and read as the idle marker.
 */
export const FOOT_MIN_STALK_PX = ARCH_BASE_PX + HALO_REACH_PX + FOOT_GAP_PX + FOOT_RADIUS_PX + HALO_REACH_PX;

/** One fill for "held" on both families (rulings 1, 2): a drone of ours is on it. 2525D's own translucent-fill opacity. */
export const HELD_FILL = 0.35;
/** An untracked truth ghost's fill (design §4.5). */
const UNTRACKED_FILL = 0.3;

/** A badge's ink box, CSS px (design §4.5: badges at least 10 px). */
export const BADGE_PX = 10;
/**
 * The badge anchors on every frame (ruling 1; S5): north-west for the role (handover now; M2e's relay), north-east for comms
 * (M2a's no contact, M2b's degraded) and the station's mast (M2a). Written once; every badge reads them.
 */
export const BADGE_NW: Point = [C - 15, C - 13];
export const BADGE_NE: Point = [C + 15, C - 13];

/**
 * MIL-STD-2525D symbol identification codes (Appendix A), each in context 2, simulation, and status 0, present. OD23: the
 * simulation frame's "S" amplifier is not drawn; the banner marks the whole display as simulated, and the legend says so.
 */
export const SIDC = {
  /** Friend (3), air (01), military vertical-takeoff UAV (110400). */
  drone: '10230100001104000000',
  /** Unknown (1), land equipment (15), entity unspecified (000000): the sensors classify nothing, so no class is claimed. */
  track: '10211500000000000000',
  /** Friend (3), land installation (20). */
  station: '10232000000000000000',
} as const;

export type Point = [number, number];

/** One outline to stroke (optionally filled or dashed). */
export interface Shape {
  points: Point[];
  /** Closed back to its first point; an open shape's ends are drawn round (the arch's legs, a badge's strokes). */
  closed: boolean;
  /** Fill opacity inside the outline, 0 for none. An open shape's fill closes it along its ends, as its backing does. */
  fill: number;
  dashed: boolean;
  width: number;
}

export interface SymbolSpec {
  name: string;
  /** The frame and its modifiers, in the tint color. */
  shapes: Shape[];
  /** The attention mark (a track's triangle; a silent drone's no-contact badge, M2a), in the attention color. */
  attention: Shape[];
  /** Whether the symbol carries a halo (every symbol does, spec §9 rule 2). */
  halo: boolean;
  /** Whether the halo also fills the frame's inside, a dark backing over any terrain. */
  backed: boolean;
  /** Its 2525D SIDC (`SIDC`); null for a mark that is no entity: the evaluator's ghosts (a drone's too), the lost point, the ring, the foot. */
  sidc: string | null;
}

function shape(points: Point[], opts: Partial<Omit<Shape, 'points'>> = {}): Shape {
  return { points, closed: true, fill: 0, dashed: false, width: STROKE_PX, ...opts };
}

/** Friend air (2525D Table I): an upright arch 14 × 17 px, from the left leg's foot over the top to the right's, open at the base. Exported for M2a's drone ghost (S5). */
export function archPoints(): Point[] {
  const pts: Point[] = [[C - ARCH_R, C + ARCH_BASE_PX]];
  for (let k = 0; k <= 24; k++) {
    const t = Math.PI - (Math.PI * k) / 24;
    pts.push([C + ARCH_R * Math.cos(t), C - ARCH_ARC_UP_PX - ARCH_R * Math.sin(t)]);
  }
  pts.push([C + ARCH_R, C + ARCH_BASE_PX]);
  return pts;
}

/**
 * Unknown ground: a quatrefoil, the outline of four lobes, `2 × (offset + radius)` px across: 18 px, its notches 2.8 px deep
 * at 45° (ruling 2).
 */
function quatrefoil(grow = 0): Point[] {
  const offset = 4.6;
  const radius = 4.4 + grow;
  const pts: Point[] = [];
  for (let k = 0; k < 96; k++) {
    const a = (2 * Math.PI * k) / 96;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    // The farthest point along this ray on any lobe's circle.
    let r = 0;
    for (const [cx, cy] of [
      [offset, 0],
      [-offset, 0],
      [0, offset],
      [0, -offset],
    ]) {
      const b = dx * cx + dy * cy;
      const disc = b * b - (cx * cx + cy * cy - radius * radius);
      if (disc >= 0) r = Math.max(r, b + Math.sqrt(disc));
    }
    pts.push([C + r * dx, C + r * dy]);
  }
  return pts;
}

function circle(r: number, n = 48): Point[] {
  return Array.from({ length: n }, (_, k): Point => {
    const a = (2 * Math.PI * k) / n;
    return [C + r * Math.cos(a), C + r * Math.sin(a)];
  });
}

function rect(x0: number, y0: number, x1: number, y1: number): Point[] {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

/**
 * Friend land installation (2525D Table I; ruling 1): a 16 × 10 rectangle with a small filled block on its top edge's middle.
 * The block's ink is 4 × 3 px (a 2 × 1 rect stroked 2 px), its base on the frame stroke's center line, so it stands 2 px proud
 * of the frame's outer edge. Exported for M2a's mast cell (S5).
 */
export function stationShapes(): Shape[] {
  return [shape(rect(C - 8, C - 5, C + 8, C + 5)), shape(rect(C - 1, C - 7, C + 1, C - 6), { fill: 1 })];
}

/** The attention mark (F44): a 6 px triangle, apex up, 3 px above the quatrefoil's halo. */
const TRIANGLE: Point[] = [
  [C, C - 20.2],
  [C + 3, C - 15],
  [C - 3, C - 15],
];

/** The handover badge (design §4.5, the NW slot; F17): two opposed half-arrows filling the NW badge box, in the frame's ink. */
function handoverBadge(): Shape[] {
  const [x, y] = BADGE_NW;
  const h = BADGE_PX / 2;
  return [
    shape(
      [
        [x - h, y - 2],
        [x + h, y - 2],
        [x + 2, y - h],
      ],
      { closed: false, width: LINE_PX.badge },
    ),
    shape(
      [
        [x + h, y + 2],
        [x - h, y + 2],
        [x - 2, y + h],
      ],
      { closed: false, width: LINE_PX.badge },
    ),
  ];
}

/**
 * The no-contact badge (design §4.5, the NE comms slot; F17): a broken ring, one open arc of `BADGE_PX` across with a gap
 * of 60 degrees at the upper right, drawn in the mark channel, so the attention ink. No slash: a slash across a symbol
 * echoes the damaged marker, which the content boundary bans, and M1.5c's tests reject it.
 */
function noContactBadge(): Shape[] {
  const [cx, cy] = BADGE_NE;
  const r = (BADGE_PX - LINE_PX.badge) / 2;
  // Screen angles, y down: the gap runs from -75 to -15 degrees (centered on -45, the upper right); the arc is the other 300.
  const from = (-15 * Math.PI) / 180;
  const sweep = (300 * Math.PI) / 180;
  const arc = Array.from({ length: 41 }, (_, k): Point => [cx + r * Math.cos(from + (sweep * k) / 40), cy + r * Math.sin(from + (sweep * k) / 40)]);
  return [shape(arc, { closed: false, width: LINE_PX.badge })];
}

/** A degraded radio's wave and bar, contained in the reserved NE badge box. */
function degradedBadge(): Shape[] {
  const [x, y] = BADGE_NE;
  const h = (BADGE_PX - LINE_PX.badge) / 2;
  return [
    shape([[x-h,y], [x-h/2,y-h], [x,y], [x+h/2,y-h], [x+h,y]], { closed: false, width: LINE_PX.badge }),
    shape(rect(x-h, y+h-1, x+h, y+h), { fill: 1, width: LINE_PX.badge }),
  ];
}

/**
 * The station's mast (U12; S5, the NE slot): a stalk `BADGE_PX` tall with a 3 px ring at its top, in the frame's ink at the
 * badge stroke. One open path, since M1.5c's collinearity rule rejects a bare two-point stalk: from the stalk's foot 5 px
 * below the anchor straight up to the ring's bottom, then once around the ring (radius 1.5, 25 points at 15 degree steps
 * from the bottom, the last on the first), ending there.
 */
function mastBadge(): Shape[] {
  const [x, y] = BADGE_NE;
  const [cy, r] = [y - 3.5, 1.5];
  // Screen angles, y down: 90 degrees is the ring's bottom. Its first and last points are the bottom exactly.
  const ring = Array.from({ length: 25 }, (_, k): Point => {
    if (k === 0 || k === 24) return [x, cy + r];
    const a = Math.PI / 2 + (k * Math.PI) / 12;
    return [x + r * Math.cos(a), cy + r * Math.sin(a)];
  });
  return [shape([[x, y + 5], ...ring], { closed: false, width: LINE_PX.badge })];
}

/** How far the climbed chevron's ink reaches each side of the frame's center line, CSS px: a badge's width (design §4.5: at least 10 px). */
const CHEVRON_HALF_PX = BADGE_PX / 2;
/**
 * Its apex and its feet above the anchor, CSS px. The feet's ink ends 1.75 px above the selection ring's (r 14, to 15 with
 * its stroke), so the mark stands clear on a selected drone too, and 7.25 px above the arch's on any other: as far up as
 * a track's attention triangle. The apex's halo ends inside the cell.
 */
const CHEVRON_APEX_UP_PX = 21;
const CHEVRON_FEET_UP_PX = 17.5;

/**
 * The climbed chevron (heal console design, item 1; the top slot): an open up-chevron above the frame, between the two badge
 * anchors, in the frame's ink at the badge stroke. A state, not an alert, so never the attention ink. Its ink is `BADGE_PX`
 * across: the points stand half the stroke inside.
 */
function climbedChevron(): Shape[] {
  const half = CHEVRON_HALF_PX - LINE_PX.badge / 2;
  return [
    shape(
      [
        [C - half, C - CHEVRON_FEET_UP_PX],
        [C, C - CHEVRON_APEX_UP_PX],
        [C + half, C - CHEVRON_FEET_UP_PX],
      ],
      { closed: false, width: LINE_PX.badge },
    ),
  ];
}

// Drone states (spec §7.4 activity, `droneState`): the fill and the NW badge carry them; the stroke is always solid (TR1).
// A patrolling drone is hollow like a searcher; the idle marker is for a drone that has not started. A drone the station
// does not hear (M2a, OD22) keeps its state's frame, fill and NW badge and carries the no-contact badge at the NE anchor.
// A climbed drone (its last heartbeat said so; under View as, its own state) carries the chevron above its frame, whatever
// else it shows.
function drone(state: DroneState, silent = false, degraded: false | 'plain' | 'attention' = false, climbed = false): SymbolSpec {
  const shapes = [shape(archPoints(), { closed: false, fill: state === 'custody' || state === 'handover' ? HELD_FILL : 0 })];
  if (state === 'idle') shapes.push(shape(circle(1.5, 12), { fill: 1 }));
  if (state === 'handover') shapes.push(...handoverBadge());
  if (degraded === 'plain') shapes.push(...degradedBadge());
  if (climbed) shapes.push(...climbedChevron());
  const name = `drone-${state}${silent ? '-silent' : degraded ? `-degraded-${degraded}` : ''}${climbed ? '-climbed' : ''}`;
  return { name, shapes, attention: silent ? noContactBadge() : degraded === 'attention' ? degradedBadge() : [], halo: true, backed: true, sidc: SIDC.drone };
}

/** A drone cell's comms variant, in the order the climbed cells are appended: heard, silent, degraded plain, degraded and depended on. */
const VARIANTS = [
  [false, false],
  [true, false],
  [false, 'plain'],
  [false, 'attention'],
] as const;
const STATES = ['search', 'custody', 'handover', 'idle'] as const;

/** A track: held (any custody link), high priority, and the attention mark (`needsMark`). Age is its ink, never its shape (OD22). */
function track(held: boolean, high: boolean, mark: boolean): SymbolSpec {
  const shapes = [shape(quatrefoil(), { fill: held ? HELD_FILL : 0 })];
  if (high) shapes.push(shape(quatrefoil(3), { width: LINE_PX.symbolHighFrame }));
  return {
    name: `track-${held ? 'held' : 'unheld'}${high ? '-high' : ''}${mark ? '-mark' : ''}`,
    shapes,
    attention: mark ? [shape(TRIANGLE, { fill: 1 })] : [],
    halo: true,
    backed: true,
    sidc: SIDC.track,
  };
}

/**
 * Every atlas cell, in cell order: `cellOf` indexes into it. Drones 0–3, tracks 4–11 (`trackCell`); M2a appends after `lost`,
 * so no cell index moves: the four silent drones first (`droneCell(state, true)`), then the group anchor (Task 7), then the
 * station with its mast (Task 8), then Truth's drone ghost (Task 10).
 */
export const SYMBOLS: SymbolSpec[] = [
  drone('search'),
  drone('custody'),
  drone('handover'),
  drone('idle'),
  ...[false, true].flatMap((held) => [false, true].flatMap((high) => [false, true].map((mark) => track(held, high, mark)))),
  { name: 'ground-station', shapes: stationShapes(), attention: [], halo: true, backed: true, sidc: SIDC.station },
  // Truth (design §4.5): the unknown frame in the truth gray, solid and hollow: the evaluator's view, neither dashed nor a reticle.
  { name: 'ghost', shapes: [shape(quatrefoil(), { width: LINE_PX.symbolGhost })], attention: [], halo: true, backed: false, sidc: null },
  // A vehicle no operator track holds: bolder and filled, the most salient mark in Truth (cold visitor #6).
  {
    name: 'ghost-untracked',
    shapes: [shape(quatrefoil(), { width: LINE_PX.symbolGhostUntracked, fill: UNTRACKED_FILL })],
    attention: [],
    halo: true,
    backed: false,
    sidc: null,
  },
  // The ring's halo outlines it without hiding the selected symbol inside. Its center line at r 14 stands 2.5 px beyond the
  // arch's halo at the apex (r 11.5); at the legs' round caps (r 11.0, ink to r 12.0) its halo, from r 11, darkens about
  // 1 px of each cap, the ring drawn over the symbol (Task 3 review m-5).
  { name: 'selection', shapes: [shape(circle(14))], attention: [], halo: true, backed: false, sidc: null },
  { name: 'foot', shapes: [shape(circle(FOOT_RADIUS_PX, 12), { fill: 1 })], attention: [], halo: true, backed: true, sidc: null },
  // A lost track (ruling 4): a point, not a frame. A hollow square at its last measured position: nothing is there now.
  { name: 'lost', shapes: [shape(rect(C - 5, C - 5, C + 5, C + 5))], attention: [], halo: true, backed: false, sidc: null },
  // A drone the station does not hear (M2a, OD22): each state's cell with the no-contact badge.
  ...(['search', 'custody', 'handover', 'idle'] as const).map((s) => drone(s, true)),
  // An out-of-contact group's label anchor (M2a, U4): a mark that draws nothing, so no shape, no halo and no entity.
  { name: 'group-anchor', shapes: [], attention: [], halo: false, backed: false, sidc: null },
  // The ground station with its mast up (M2a, U12; S5): the installation's frame and block, and the mast in the NE slot.
  { name: 'ground-station-mast', shapes: [...stationShapes(), ...mastBadge()], attention: [], halo: true, backed: true, sidc: SIDC.station },
  // Truth's drone ghost (M2a, U1; S5): a drone the station does not hear, at its true position. The drone cells' arch, hollow
  // and solid at the vehicle ghost's width, in the truth gray it is tinted; no SIDC, as the vehicles' ghosts have none: the
  // evaluator's mark is no entity.
  { name: 'drone-ghost', shapes: [shape(archPoints(), { closed: false, width: LINE_PX.symbolGhost })], attention: [], halo: true, backed: false, sidc: null },
  // M2b appends after every M2a cell. A source is evaluator geometry, never a 2525 entity.
  { name: 'jammer-ghost', shapes: [shape(rect(C-6,C-6,C+6,C+6), { width: LINE_PX.symbolGhost }), shape([[C,C-6],[C,C-10],[C+3,C-10]], { closed: false, width: LINE_PX.symbolGhost })], attention: [], halo: true, backed: false, sidc: null },
  ...(['search','custody','handover','idle'] as const).flatMap((state) => (['plain','attention'] as const).map((tone) => drone(state, false, tone))),
  // The heal console's cells append after every M2b cell: each drone cell again with the climbed chevron, by state and then
  // by comms variant (`VARIANTS`).
  ...STATES.flatMap((state) => VARIANTS.map(([silent, degraded]) => drone(state, silent, degraded, true))),
];

/**
 * The box a symbol's ink covers about its anchor, CSS px, y down: every shape and attention mark,
 * widened by half its stroke and, where the symbol has one, the halo (the atlas strokes the halo
 * with round joins, so it reaches no further). Four floats per atlas cell, in cell order
 * (x0, y0, x1, y1): what the label layer keeps its labels clear of. A cell with no points (the group anchor) covers
 * nothing: [0, 0, 0, 0] at its anchor. Built once.
 */
export const EXTENTS: Float32Array = (() => {
  const out = new Float32Array(SYMBOLS.length * 4);
  SYMBOLS.forEach((spec, cell) => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const s of [...spec.shapes, ...spec.attention]) {
      const pad = s.width / 2 + (spec.halo ? HALO_PX : 0);
      for (const [x, y] of s.points) {
        x0 = Math.min(x0, x - C - pad);
        y0 = Math.min(y0, y - C - pad);
        x1 = Math.max(x1, x - C + pad);
        y1 = Math.max(y1, y - C + pad);
      }
    }
    out.set(x0 <= x1 ? [x0, y0, x1, y1] : [0, 0, 0, 0], cell * 4);
  });
  return out;
})();

const INDEX = new Map(SYMBOLS.map((s, i) => [s.name, i]));

/** The atlas cell of the symbol named `name`. */
export function cellOf(name: string): number {
  const i = INDEX.get(name);
  if (i === undefined) throw new Error(`no symbol ${name}`);
  return i;
}

/** Each drone state's cell, looked up once: the frame loop indexes it without building a name. */
const DRONE_CELLS: Record<DroneState, number> = {
  search: cellOf('drone-search'),
  custody: cellOf('drone-custody'),
  handover: cellOf('drone-handover'),
  idle: cellOf('drone-idle'),
};

/** Each drone state's silent cell (M2a), looked up once as `DRONE_CELLS` is. */
const SILENT_CELLS: Record<DroneState, number> = {
  search: cellOf('drone-search-silent'),
  custody: cellOf('drone-custody-silent'),
  handover: cellOf('drone-handover-silent'),
  idle: cellOf('drone-idle-silent'),
};

const DEGRADED_CELLS = Object.fromEntries((['search', 'custody', 'handover', 'idle'] as const).map((state) => [state, { plain: cellOf(`drone-${state}-degraded-plain`), attention: cellOf(`drone-${state}-degraded-attention`) }])) as Record<DroneState, Record<'plain' | 'attention', number>>;

/** Each state's climbed cells by comms variant (`VARIANTS`' order), looked up once. */
const CLIMBED_CELLS = Object.fromEntries(STATES.map((state) => [state, VARIANTS.map(([silent, degraded]) => cellOf(`drone-${state}${silent ? '-silent' : degraded ? `-degraded-${degraded}` : ''}-climbed`))])) as Record<DroneState, number[]>;

/**
 * The atlas cell of a drone in state `state`: silent with the no-contact badge, or degraded with its badge (the attention ink
 * where custody depends on it), and `climbed` with the chevron above its frame.
 */
export function droneCell(state: DroneState, silent = false, degraded: false | 'plain' | 'attention' = false, climbed = false): number {
  if (climbed) return CLIMBED_CELLS[state][silent ? 1 : degraded === 'plain' ? 2 : degraded === 'attention' ? 3 : 0];
  return silent ? SILENT_CELLS[state] : degraded ? DEGRADED_CELLS[state][degraded] : DRONE_CELLS[state];
}

/** What a track's cell shows: held (any custody link), high priority, and the attention mark (`needsMark`). Named, so no call can pass them in another order. */
export interface TrackCellOf {
  held: boolean;
  high: boolean;
  mark: boolean;
}

/** The atlas cell of a track (cells 4–11; S5). Age is its ink, never its cell (OD22). */
export function trackCell({ held, high, mark }: TrackCellOf): number {
  return 4 + (held ? 4 : 0) + (high ? 2 : 0) + (mark ? 1 : 0);
}

/** The bounding box of a symbol's frame (stroke center lines), CSS px: width and height. */
export function frameSize(spec: SymbolSpec): { width: number; height: number } {
  const pts = spec.shapes.flatMap((s) => s.points);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}
