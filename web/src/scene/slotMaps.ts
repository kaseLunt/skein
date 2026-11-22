import { LINE_PX } from './lineWidths';
import { BADGE_NE, BADGE_NW, BADGE_PX, BOX_PX, EXTENTS, HALO_PX, SIDC, SYMBOLS, cellOf, droneCell, trackCell } from './symbolGeometry';

/*
 * The slot maps (design §4.5, TR1 for every symbol; standards rulings 1–4): for each symbol, the slots a condition may
 * change and the value each condition owns there. No slot value has two owners; no symbol is dashed (dashed means planned:
 * previews and pending orders only); a condition a later milestone adds is reserved here, with no cell, until it is drawn
 * (S5: the drone's "no contact", "silent" and "last heard" are live from M2a Task 6, the broken ring at the NE anchor in its
 * own cells; the station's "mast up" from M2a Task 8, the mast at its NE anchor; the drone's "climbed", the chevron in its top
 * slot, and the relay's `RELAY`, from the heal console). `slotMaps.test.ts` checks the geometry; `slotSprites` the pixels.
 */

/** The milestone a condition comes with: live from M1, M1.5 or M2a, or reserved for a later slice (M2's; `'M1.5d'` joins only under the Task 12 contingency). */
export type Since = 'M1' | 'M1.5' | 'M2a' | 'M2b' | 'M2c' | 'M2e';
/** Where a slot is drawn: in the atlas cell (`cell` against `base` shows it), the instance's tint, the label, or a line layer. */
export type DrawnBy = 'atlas' | 'tint' | 'label' | 'layer';
export type Slot = 'fill' | 'frame' | 'nw' | 'ne' | 'top' | 'mark' | 'outer' | 'ink' | 'tone' | 'altitude' | 'line2' | 'leader' | 'ellipse' | 'trail' | 'ring';

export interface Condition {
  /** What it means, in the legend's words. */
  name: string;
  slot: Slot;
  /** The value it owns in that slot. */
  value: string;
  since: Since;
  drawnBy: DrawnBy;
  /** Drawn in the atlas and live: its symbol in this condition; null otherwise. */
  cell: number | null;
  /** The same symbol without it; null for the symbol's baseline. */
  base: number | null;
}

export interface SlotMap {
  symbol: 'drone' | 'track' | 'ghost' | 'station' | 'lost';
  /** Its 2525D SIDC; null for the evaluator's ghost and the lost point, which are no entity symbols. */
  sidc: string | null;
  conditions: Condition[];
}

const live = (since: Since, drawnBy: DrawnBy, cell: number | null = null, base: number | null = null) => ({ since, drawnBy, cell, base });
const reserved = (since: Since, drawnBy: DrawnBy) => ({ since, drawnBy, cell: null, base: null });
const held = (high: boolean, mark: boolean) => trackCell({ held: true, high, mark });

export const SLOT_MAPS: SlotMap[] = [
  {
    symbol: 'drone',
    sidc: SIDC.drone,
    conditions: [
      { name: 'searching', slot: 'fill', value: 'hollow', ...live('M1', 'atlas', droneCell('search')) },
      { name: 'holding custody', slot: 'fill', value: 'filled 0.35', ...live('M1', 'atlas', droneCell('custody'), droneCell('search')) },
      { name: 'idle', slot: 'fill', value: 'hollow, center dot', ...live('M1', 'atlas', droneCell('idle'), droneCell('search')) },
      { name: 'handing over', slot: 'nw', value: 'two opposed half-arrows', ...live('M1.5', 'atlas', droneCell('handover'), droneCell('custody')) },
      { name: 'handing over', slot: 'line2', value: 'HANDOVER', ...live('M1', 'label') },
      { name: 'relay', slot: 'nw', value: 'R', ...reserved('M2e', 'atlas') },
      { name: 'no contact', slot: 'ne', value: 'broken ring', ...live('M2a', 'atlas', droneCell('search', true), droneCell('search')) },
      { name: 'degraded', slot: 'ne', value: 'wave with a bar', ...live('M2b', 'atlas', droneCell('search', false, 'plain'), droneCell('search')) },
      { name: 'silent', slot: 'tone', value: 'friendly at 0.78 luminance', ...live('M2a', 'tint') },
      // As built (heal console design, item 1): above the frame, in the atlas, so the mark stands with the symbol at every
      // zoom and never waits on a label; design §4.5 had reserved it before the altitude figure.
      { name: 'climbed', slot: 'top', value: 'open up-chevron', ...live('M2c', 'atlas', droneCell('search', false, false, true), droneCell('search')) },
      { name: 'relay (climbed, heard directly)', slot: 'line2', value: 'RELAY', ...live('M2c', 'label') },
      { name: 'altitude', slot: 'line2', value: '180 M AGL', ...live('M1', 'label') },
      { name: 'last heard', slot: 'line2', value: 'LAST 0:42', ...live('M2a', 'label') },
      { name: 'deaf', slot: 'line2', value: 'DEAF 0:14', ...live('M2b', 'label') },
      { name: 'jammed', slot: 'line2', value: 'JAMMED', ...live('M2b', 'label') },
      { name: 'selected', slot: 'ring', value: 'white ring', ...live('M1', 'layer') },
    ],
  },
  {
    symbol: 'track',
    sidc: SIDC.track,
    conditions: [
      { name: 'unheld', slot: 'fill', value: 'hollow', ...live('M1', 'atlas', trackCell({ held: false, high: false, mark: true })) },
      { name: 'held (custody)', slot: 'fill', value: 'filled 0.35', ...live('M1', 'atlas', held(false, true), trackCell({ held: false, high: false, mark: true })) },
      { name: 'stale (not measured for 10 s)', slot: 'ink', value: 'the unknown yellow at 48 % luminance', ...live('M1.5', 'tint') },
      { name: 'needs attention', slot: 'mark', value: 'triangle', ...live('M1', 'atlas', held(false, true), held(false, false)) },
      { name: 'high priority', slot: 'outer', value: 'outer frame', ...live('M1', 'atlas', held(true, false), held(false, false)) },
      { name: 'speed leader (10 s)', slot: 'leader', value: 'line from the center', ...live('M1', 'layer') },
      { name: 'area of uncertainty (2σ)', slot: 'ellipse', value: 'solid ellipse', ...live('M1', 'layer') },
      { name: 'trail', slot: 'trail', value: 'last 60 s, solid', ...live('M1.5', 'layer') },
      { name: 'dead-reckoned', slot: 'trail', value: 'dotted since the last measurement', ...live('M1.5', 'layer') },
      { name: 'unheld', slot: 'line2', value: 'UNHELD', ...live('M1', 'label') },
      { name: 'stale (not measured for 10 s)', slot: 'line2', value: 'STALE 0:12', ...live('M1.5', 'label') },
      { name: 'short of its slots', slot: 'line2', value: '1 OF 2', ...live('M1.5', 'label') },
      { name: 'high priority', slot: 'line2', value: 'HIGH', ...live('M1', 'label') },
      { name: 'selected', slot: 'ring', value: 'white ring', ...live('M1', 'layer') },
    ],
  },
  {
    symbol: 'ghost',
    sidc: null,
    conditions: [
      { name: 'true vehicle, tracked', slot: 'frame', value: '1.5 px, hollow', ...live('M1', 'atlas', cellOf('ghost')) },
      { name: 'true vehicle, not in the picture', slot: 'frame', value: '2.5 px, 30 % fill', ...live('M1.5', 'atlas', cellOf('ghost-untracked'), cellOf('ghost')) },
      { name: 'true vehicle, not in the picture', slot: 'line2', value: 'NOT IN PICTURE', ...live('M1.5', 'label') },
    ],
  },
  {
    symbol: 'station',
    sidc: SIDC.station,
    conditions: [
      { name: 'ground station', slot: 'frame', value: 'rectangle with its block', ...live('M1', 'atlas', cellOf('ground-station')) },
      { name: 'mast up', slot: 'ne', value: 'mast', ...live('M2a', 'atlas', cellOf('ground-station-mast'), cellOf('ground-station')) },
    ],
  },
  {
    symbol: 'lost',
    sidc: null,
    conditions: [
      { name: 'lost track', slot: 'frame', value: '10 px hollow square, alert ink', ...live('M1.5', 'atlas', cellOf('lost')) },
      { name: 'lost track', slot: 'line2', value: 'LOST · LAST MEASURED T+04:40', ...live('M1.5', 'label') },
    ],
  },
];

const C = BOX_PX / 2;

/**
 * The box a slot's ink lies in, CSS px within the cell (y down), for `cell` against `base`: a badge's box with its stroke;
 * for the mark, and for a drone's top slot (the climbed chevron, in the frame's ink), the space above the base's frame; for the fill and the frame, the outline's ink in either cell (its first
 * shape with its stroke: the mark keeps its own slot); the whole cell for the outer frame. The test checks the geometry
 * inside it, `slotSprites` the pixels inside and out.
 */
export function slotBox(slot: Slot, cell: number, base: number): [number, number, number, number] {
  const h = BADGE_PX / 2 + LINE_PX.badge;
  if (slot === 'nw') return [BADGE_NW[0] - h, BADGE_NW[1] - h, BADGE_NW[0] + h, BADGE_NW[1] + h];
  if (slot === 'ne') return [BADGE_NE[0] - h, BADGE_NE[1] - h, BADGE_NE[0] + h, BADGE_NE[1] + h];
  if (slot === 'outer') return [0, 0, BOX_PX, BOX_PX];
  if (slot === 'mark' || slot === 'top') return [C - 5, 0, C + 5, C + EXTENTS[base * 4 + 1] + HALO_PX];
  // The outline's ink: its points widened by half its stroke. Not `EXTENTS`, which would take in a track's attention mark.
  const ink = (k: number) => {
    const { points, width } = SYMBOLS[k].shapes[0];
    const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
    return [Math.min(...xs) - width / 2, Math.min(...ys) - width / 2, Math.max(...xs) + width / 2, Math.max(...ys) + width / 2];
  };
  const [a, b] = [ink(cell), ink(base)];
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}
