import type { DroneState } from '../transport/frame';
import { LINE_PX } from './lineWidths';

/**
 * The operator view's symbols (spec §7.2, §9 rule 2), hand-built after MIL-STD-2525 frame logic:
 * affiliation by frame shape (friendly air, unknown ground, friendly installation), state by
 * fill and modifiers. Each symbol is drawn in a `BOX_PX` square of CSS pixels, centred, as plain
 * shapes this module describes and `symbolAtlas.ts` rasterizes; `symbolGeometry.test.ts` checks
 * their size and stroke width without a browser.
 */

/** Every symbol cell is this many CSS pixels square; the sprite shader draws it at this size. */
export const BOX_PX = 40;
/** Frame strokes, CSS px. */
export const STROKE_PX = LINE_PX.symbolStroke;
/** The dark halo around every frame, beyond the stroke, CSS px. */
export const HALO_PX = LINE_PX.symbolHalo;

const C = BOX_PX / 2;

/** The friendly air frame's half width and half height, CSS px: an 18 × 14 frame about the anchor. */
const ARCH_HALF_W = 9;
const ARCH_HALF_H = 7;
/** The radius of the dot that marks the ground under a drone, CSS px. */
const FOOT_RADIUS_PX = 2;
/** How far a symbol's halo reaches past the centre line of its stroke, CSS px. */
const HALO_REACH_PX = STROKE_PX / 2 + HALO_PX;
/** Clear ground between a drone's frame and its foot, halo to halo, CSS px. */
const FOOT_GAP_PX = 5;
/**
 * A drone's foot is drawn only where its stalk is at least this long on screen, px: the drone
 * frame's halo reaches `ARCH_HALF_H + HALO_REACH_PX` below the anchor, the foot's halo
 * `FOOT_RADIUS_PX + HALO_REACH_PX` around the foot, and `FOOT_GAP_PX` of ground lies between.
 * Shorter, the foot would touch the frame, or sit inside it looking straight down and read as the
 * idle marker.
 */
export const FOOT_MIN_STALK_PX = ARCH_HALF_H + HALO_REACH_PX + FOOT_GAP_PX + FOOT_RADIUS_PX + HALO_REACH_PX;

export type Point = [number, number];

/** One outline to stroke (optionally filled or dashed). */
export interface Shape {
  points: Point[];
  closed: boolean;
  /** Fill opacity inside the outline, 0 for none. */
  fill: number;
  dashed: boolean;
  width: number;
}

export interface SymbolSpec {
  name: string;
  /** The frame and its modifiers, in the tint colour. */
  shapes: Shape[];
  /** The attention mark (an unheld track's triangle), in the attention colour. */
  attention: Shape[];
  /** Whether the symbol carries a halo (every symbol does, spec §9 rule 2). */
  halo: boolean;
  /** Whether the halo also fills the frame's inside, a dark backing over any terrain. */
  backed: boolean;
}

function shape(points: Point[], opts: Partial<Omit<Shape, 'points'>> = {}): Shape {
  return { points, closed: true, fill: 0, dashed: false, width: STROKE_PX, ...opts };
}

/** Friendly air: a half-ellipse on a flat base, 18 × 14 px. */
function arch(): Point[] {
  const pts: Point[] = [];
  for (let k = 0; k <= 24; k++) {
    const t = (Math.PI * k) / 24;
    pts.push([C + ARCH_HALF_W * Math.cos(t), C + ARCH_HALF_H - 2 * ARCH_HALF_H * Math.sin(t)]);
  }
  return pts;
}

/** Unknown ground: a quatrefoil, the outline of four lobes, `2 × (offset + radius)` px across. */
function quatrefoil(grow = 0): Point[] {
  const offset = 3.6;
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

/** The unheld track's attention mark: a 6 px triangle about 3 px above the frame. */
const TRIANGLE: Point[] = [
  [C, 3],
  [C + 3, 8.2],
  [C - 3, 8.2],
];

// Drone states (spec §7.4 activity, `droneState`): the frame's fill and stroke carry them. A
// patrolling drone is hollow like a searcher; the idle marker is for a drone that has not started.

function drone(state: DroneState): SymbolSpec {
  const frame = arch();
  const shapes = [
    shape(frame, {
      fill: state === 'custody' || state === 'handover' ? 0.35 : 0,
      dashed: state === 'handover',
    }),
  ];
  if (state === 'idle') shapes.push(shape(circle(1.5, 12), { fill: 1 }));
  return { name: `drone-${state}`, shapes, attention: [], halo: true, backed: true };
}

/** A track's state: held (a custody link reaches it), stale (older than `FRESH_S`), high priority. */
function track(held: boolean, stale: boolean, high: boolean): SymbolSpec {
  const shapes = [shape(quatrefoil(), { fill: held ? 0.2 : 0, dashed: stale })];
  if (high) shapes.push(shape(quatrefoil(3), { width: LINE_PX.symbolHighFrame }));
  return {
    name: `track-${held ? 'held' : 'unheld'}${stale ? '-stale' : ''}${high ? '-high' : ''}`,
    shapes,
    attention: held ? [] : [shape(TRIANGLE, { fill: 1 })],
    halo: true,
    backed: true,
  };
}

/** Every atlas cell, in cell order: `cellOf` indexes into it. */
export const SYMBOLS: SymbolSpec[] = [
  drone('search'),
  drone('custody'),
  drone('handover'),
  drone('idle'),
  ...[false, true].flatMap((held) =>
    [false, true].flatMap((stale) => [false, true].map((high) => track(held, stale, high))),
  ),
  {
    // Friendly installation: a rectangle with a filled bar on top, 16 × 14 px.
    name: 'ground-station',
    shapes: [shape(rect(C - 8, C - 3, C + 8, C + 7)), shape(rect(C - 8, C - 7, C + 8, C - 3), { fill: 1 })],
    attention: [],
    halo: true,
    backed: true,
  },
  {
    // Truth: a hollow, dashed unknown-ground frame in the truth grey, the poorer layer by its ink,
    // its thinner dashed stroke and its empty inside; its halo, like every symbol's, keeps it
    // readable over any ground, a track's ellipse included (spec §9 rule 2).
    name: 'ghost',
    shapes: [shape(quatrefoil(), { dashed: true, width: LINE_PX.symbolGhost })],
    attention: [],
    halo: true,
    backed: false,
  },
  // The ring's halo outlines it without hiding the selected symbol inside.
  { name: 'selection', shapes: [shape(circle(13))], attention: [], halo: true, backed: false },
  { name: 'foot', shapes: [shape(circle(FOOT_RADIUS_PX, 12), { fill: 1 })], attention: [], halo: true, backed: true },
  {name:'jammer-ghost',shapes:[shape(rect(C-6,C-6,C+6,C+6),{dashed:true}),shape([[C,C-10],[C,C+10]],{closed:false})],attention:[],halo:true,backed:false},
  ...(['silent','degraded'] as const).map((kind)=>({name:`radio-${kind}`,shapes:radioBadge(kind),attention:[],halo:true,backed:false})),
  ...(['search','custody','handover','idle'] as const).flatMap((state)=>(['silent','degraded'] as const).map((kind)=>{
    const base=drone(state);return {...base,name:`${base.name}-${kind}`,shapes:[...base.shapes,...radioBadge(kind)]};
  })),
];

function radioBadge(kind:'silent'|'degraded'):Shape[] {
  return kind==='silent'
    ? [shape([[26,5],[36,15]],{closed:false}),shape([[26,15],[36,5]],{closed:false})]
    : [shape([[26,12],[28,7],[30,12],[32,7],[34,12]],{closed:false}),shape([[26,15],[36,15]],{closed:false})];
}

export function radioDroneCell(state:DroneState,condition:'silent'|'degraded'):number {return cellOf(`drone-${state}-${condition}`);}

/**
 * The box a symbol's ink covers about its anchor, CSS px, y down: every shape and attention mark,
 * widened by half its stroke and, where the symbol has one, the halo (the atlas strokes the halo
 * with round joins, so it reaches no further). Four floats per atlas cell, in cell order
 * (x0, y0, x1, y1): what the label layer keeps its labels clear of. Built once.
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
    out.set([x0, y0, x1, y1], cell * 4);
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

/** The atlas cell of a drone in state `state`. */
export function droneCell(state: DroneState): number {
  return DRONE_CELLS[state];
}

/** The atlas cell of a track. */
export function trackCell(held: boolean, stale: boolean, high: boolean): number {
  return 4 + (held ? 4 : 0) + (stale ? 2 : 0) + (high ? 1 : 0);
}

/** The bounding box of a symbol's frame (stroke centre lines), CSS px: width and height. */
export function frameSize(spec: SymbolSpec): { width: number; height: number } {
  const pts = spec.shapes.flatMap((s) => s.points);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}
