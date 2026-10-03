import { areaStyle } from '../scene/Areas';
import { BOUNDARY_STYLE } from '../scene/Boundary';
import { FOOTPRINT_STYLES, drawsFootprint } from '../scene/Footprint';
import { LINE_PX } from '../scene/lineWidths';
import { LINK_STYLES } from '../scene/Links';
import { COLORS, CONTEXT_LUMINANCE, CONTOUR_ALPHA } from '../scene/palette';
import { ROAD_STYLE } from '../scene/Roads';
import { cellOf, droneCell, trackCell } from '../scene/symbolGeometry';
import { FRESH_S } from '../scene/trackState';
import { DR_STYLE, TRAIL_STYLE } from '../scene/Trails';
import { LEADER_S, TRACK_STYLES } from '../scene/Tracks';
import { ERROR_LINE_STYLE } from '../scene/TruthLens';
import type { Lens } from '../state/store';
import { LOST_MARK_S, ON_DELAY_S } from './alerts';
import type { LayerToggle } from './layerToggles';
import { coverageLegend } from './LensSwitch';
import { NIS_95 } from './nis';

export { LAYER_DEFAULTS, type LayerToggle } from './layerToggles';

/*
 * The Layers panel is the legend (design §4.11, F31): every swatch built from the map's own constants (`layers.test.ts`
 * checks each against its source, and that each follows it), every row named in 2525's terms where 2525 has one (the
 * standards rulings' legend rows), a toggle only where hiding is safe (C13). M2a appends its rows to the Picture and Truth
 * groups and adds `'comms'` to `LayerToggle` (S8).
 */

/** A swatch drawn by the map's own code: a symbol cell in its ink (a number: a track's age), a line in its layer's style, the context ground, or the View-as wash. */
export type Swatch =
  | { kind: 'glyph'; cell: number; ink: 'friendly' | 'truth' | 'alert' | number }
  | { kind: 'line'; color: string; widthPx: number; opacity: number; dash: { on: number; gap: number } | null }
  | { kind: 'ground'; luminance: number }
  | { kind: 'wash' };

export interface LayerRow {
  id: string;
  label: string;
  caption?: string;
  swatch: Swatch;
  /** What the row's checkbox hides, by the row's own id; null where hiding is not safe (C13). */
  toggle: LayerToggle | 'footprint' | null;
}

export interface LayerGroup {
  id: 'basemap' | 'picture' | 'truth' | 'view';
  title: string;
  rows: LayerRow[];
  foot?: string;
}

export interface LayersContext {
  lens: Lens;
  viewDrone: number | null;
}

/** The data's sources (design §4.11); M1.5d adds the imagery's. */
export const SOURCES = 'Elevation USGS 3DEP · Roads US Census TIGER/Line';
/** OD23: the documented deviation from 2525D's simulation frames. */
export const SIMULATED = 'Every symbol is in simulation context (2525D context 2, in each SIDC). The banner marks the whole display as simulated, so no S is drawn on each symbol (OD23).';

/** A line swatch in layer style `s`, as the map draws it; a vertex-colored layer's in the ink `color` it takes. */
const line = (s: { color: string; widthPx: number; opacity: number; dash?: { on: number; gap: number } }, color = s.color): Swatch => ({ kind: 'line', color, widthPx: s.widthPx, opacity: s.opacity, dash: s.dash ?? null });

/**
 * Whether a row's toggle does nothing in `lens`: the footprint's, where the lens draws no footprint (`drawsFootprint`, the
 * map's own rule), as the card's Footprint control is off there (SYNC B7 (2)). Every other toggle acts in every lens.
 */
export function toggleOff(toggle: LayerToggle | 'footprint', lens: Lens): boolean {
  return toggle === 'footprint' && !drawsFootprint(lens);
}

/** The legend's groups for the lens shown (design §4.11): Basemap and Picture always, Truth in Truth, View as under View as. */
export function layerGroups(ctx: LayersContext): LayerGroup[] {
  const groups: LayerGroup[] = [
    {
      id: 'basemap',
      title: 'Basemap',
      foot: SOURCES,
      rows: [
        { id: 'contours', label: 'Contours', caption: 'every 50 m', swatch: { kind: 'line', color: COLORS.contour, widthPx: LINE_PX.contour, opacity: CONTOUR_ALPHA, dash: null }, toggle: 'contours' },
        { id: 'roads', label: 'Roads', swatch: line(ROAD_STYLE), toggle: 'roads' },
        { id: 'context', label: 'Terrain beyond the exercise area', caption: 'at half brightness; nothing moves there', swatch: { kind: 'ground', luminance: CONTEXT_LUMINANCE }, toggle: 'context' },
        { id: 'boundary', label: 'Exercise boundary', caption: 'always shown', swatch: line(BOUNDARY_STYLE), toggle: null },
      ],
    },
    {
      id: 'picture',
      title: 'Picture',
      foot: SIMULATED,
      rows: [
        { id: 'drone', label: 'Drone: friend air', caption: 'filled holding custody · hollow searching · a center dot idle', swatch: { kind: 'glyph', cell: droneCell('custody'), ink: 'friendly' }, toggle: null },
        { id: 'handover', label: 'Handing over', caption: 'the north-west badge', swatch: { kind: 'glyph', cell: droneCell('handover'), ink: 'friendly' }, toggle: null },
        { id: 'track', label: 'Track: unknown ground vehicle', caption: 'filled when held (custody); named by station number', swatch: { kind: 'glyph', cell: trackCell({ held: true, high: false, mark: false }), ink: 0 }, toggle: null },
        { id: 'stale', label: 'Stale track', caption: `not measured for ${FRESH_S} s: darker, the triangle, STALE 0:12`, swatch: { kind: 'glyph', cell: trackCell({ held: true, high: false, mark: true }), ink: FRESH_S }, toggle: null },
        { id: 'attention', label: 'Needs attention', caption: `unheld at once, short of its slots for ${ON_DELAY_S} s, or stale`, swatch: { kind: 'glyph', cell: trackCell({ held: false, high: false, mark: true }), ink: 0 }, toggle: null },
        { id: 'high', label: 'High priority', caption: 'the outer frame', swatch: { kind: 'glyph', cell: trackCell({ held: true, high: true, mark: false }), ink: 0 }, toggle: null },
        { id: 'ellipse', label: 'Area of uncertainty (2σ)', swatch: line(TRACK_STYLES.outline, COLORS.trackFresh), toggle: null },
        { id: 'leader', label: `Speed leader (${LEADER_S} s)`, swatch: line(TRACK_STYLES.leader, COLORS.trackFresh), toggle: null },
        { id: 'links', label: 'Pairing line (custody)', swatch: line(LINK_STYLES.custody), toggle: 'links' },
        { id: 'trails', label: 'Trail: the last 60 s', swatch: line(TRAIL_STYLE, COLORS.trackFresh), toggle: 'trails' },
        { id: 'deadReckoned', label: 'Dead-reckoned since the last measurement', caption: 'dotted', swatch: line(DR_STYLE, COLORS.trackStale), toggle: null },
        { id: 'areaP1', label: 'Watch area P1 (high)', swatch: line(areaStyle(2)), toggle: null },
        { id: 'areaP2', label: 'Watch area P2 (normal)', swatch: line(areaStyle(1)), toggle: null },
        { id: 'orders', label: 'Order in progress', caption: 'dashed until at the station', swatch: line(areaStyle(1, true)), toggle: null },
        { id: 'footprint', label: "The selected drone's footprint", swatch: line(FOOTPRINT_STYLES.outline), toggle: 'footprint' },
        { id: 'lost', label: 'Lost track: its last measured position', caption: `until acknowledged, or for ${LOST_MARK_S} s`, swatch: { kind: 'glyph', cell: cellOf('lost'), ink: 'alert' }, toggle: null },
        { id: 'station', label: 'Ground station: friend land installation', swatch: { kind: 'glyph', cell: cellOf('ground-station'), ink: 'friendly' }, toggle: null },
      ],
    },
  ];
  if (ctx.lens === 'truth') {
    groups.push({
      id: 'truth',
      title: 'Truth',
      foot: "The evaluator's view of where the vehicles are; no SIDC: these are not operator symbols.",
      rows: [
        { id: 'ghost', label: 'Vehicle, held by a track', swatch: { kind: 'glyph', cell: cellOf('ghost'), ink: 'truth' }, toggle: null },
        { id: 'untracked', label: 'Vehicle not in the picture', swatch: { kind: 'glyph', cell: cellOf('ghost-untracked'), ink: 'truth' }, toggle: null },
        { id: 'errorLines', label: 'Error line: vehicle to its track', swatch: line(ERROR_LINE_STYLE), toggle: 'errorLines' },
      ],
    });
  }
  if (ctx.lens === 'view') groups.push({ id: 'view', title: 'View as', rows: [{ id: 'coverage', label: coverageLegend(ctx.viewDrone), swatch: { kind: 'wash' }, toggle: null }] });
  return groups;
}

/**
 * Every abbreviation and code the view shows, defined (1472H §5.17.14.2.7): the Layers panel's foot. Each example is
 * written as the view writes it (`layers.test.ts` checks it against the view's own formatters).
 */
export const GLOSSARY: readonly [string, string][] = [
  ['T039', 'Station track number (2525 field T): the ground station numbers its own picture and never reuses a number'],
  ['D12·#26', "A drone's own name for a track: drone 12's 26th"],
  ['V4', 'A vehicle as the evaluator numbers it: Truth alone, never an operator symbol'],
  ['GS', 'The ground station'],
  ['AGL · MSL', 'Height above the ground · above mean sea level'],
  ['P1 · P2', 'Area priority: high (weight 2) · normal (weight 1)'],
  ['2σ', 'Two standard deviations: the area of uncertainty holds the vehicle about 86 % of the time'],
  ['NIS', `Normalized innovation squared, the filter's consistency check; ${NIS_95.toFixed(2)} is its 95 % bound (χ², 2 degrees of freedom)`],
  ['T+05:10', 'Mission time since the run began'],
  ['301405Z SEP 26', 'Date-time group in Zulu (UTC): the 30th, 14:05, September 2026'],
  ['SIDC', 'The 2525D code each symbol carries: its identity, symbol set and status'],
  ['MGRS', 'Military Grid Reference System: 11S QA 2231 3450 is to 10 m'],
];
