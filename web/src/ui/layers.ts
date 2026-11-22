import * as THREE from 'three';
import { areaStyle } from '../scene/Areas';
import { BOUNDARY_STYLE } from '../scene/Boundary';
import { MEASURED_DIAGONAL, MEASURED_STYLE, type MeasuredRegionState, SOURCE_FOOTPRINT_DIAGONAL, SOURCE_FOOTPRINT_STYLE, measuredRegionState } from '../scene/InterferenceLayer';
import { COMMS_STYLE } from '../scene/Comms';
import { FOOTPRINT_STYLES, drawsFootprint } from '../scene/Footprint';
import { GRID_STYLE } from '../scene/grid';
import { OUTLINE_STYLE, type GroupOutlineState } from '../scene/GroupOutlines';
import { IMAGERY_CAPTION } from '../scene/imagery';
import { LINE_PX } from '../scene/lineWidths';
import { LINK_STYLES } from '../scene/Links';
import { COLORS, CONTEXT_LUMINANCE, CONTOUR_ALPHA } from '../scene/palette';
import type { HatchDiagonal } from '../scene/radio';
import { ROAD_STYLE } from '../scene/Roads';
import { cellOf, droneCell, trackCell } from '../scene/symbolGeometry';
import { drawsStationAlerts } from '../scene/Symbols';
import { COVERAGE_WASH } from '../scene/terrainMaterial';
import { FRESH_S } from '../scene/trackState';
import { DR_STYLE, TRAIL_STYLE } from '../scene/Trails';
import { LEADER_S, TRACK_STYLES } from '../scene/Tracks';
import { ERROR_LINE_STYLE } from '../scene/TruthLens';
import type { Lens } from '../state/store';
import { LOST_MARK_S, ON_DELAY_S } from './alerts';
import { badgeText } from './labels';
import type { LayerToggle } from './layerToggles';
import { coverageLegend } from './LensSwitch';
import { NIS_95 } from './nis';
import { lensName } from './trackNames';

export { LAYER_DEFAULTS, type LayerToggle } from './layerToggles';

/*
 * The Layers panel is the legend (design §4.11, F31): every swatch built from the map's own constants (`layers.test.ts`
 * checks each against its source, and that each follows it), every row named in 2525's terms where 2525 has one (the
 * standards rulings' legend rows), a toggle only where hiding is safe (C13). M2a appends its rows to the Picture and Truth
 * groups and adds `'comms'` to `LayerToggle` (S8).
 */

/**
 * A swatch drawn by the map's own code: a symbol cell in its ink (a number: a track's age; `friendly-silent`, a drone the
 * station does not hear, M2a), a line in its layer's style, a hatched cell in its layer's style with its hatch running the
 * layer's own way (`interferenceSegments`' diagonal), the context ring's ground in the color its shader gives the lit
 * ground, the View-as wash: the lit ground beside the same ground washed as its shader washes the freshest cell, or a group
 * badge: words on a label's pill, as the label layer draws them (`.swatch.badge` takes `.label`'s pill and type).
 */
export type Swatch =
  | { kind: 'glyph'; cell: number; ink: 'friendly' | 'friendly-silent' | 'truth' | 'alert' | number }
  | { kind: 'line'; color: string; widthPx: number; opacity: number; dash: { on: number; gap: number } | null }
  | { kind: 'hatch'; color: string; widthPx: number; opacity: number; diagonal: HatchDiagonal }
  | { kind: 'ground'; color: string }
  | { kind: 'wash'; ground: string; washed: string }
  | { kind: 'badge'; text: string };

export interface LayerRow {
  id: string;
  label: string;
  caption?: string;
  swatch: Swatch;
  /**
   * What the row's checkbox hides, by the row's own id; null where hiding is not safe (C13). `'basemap'` is no checkbox: the
   * Basemap row's Relief or Imagery control, the store's `basemap` (`setBasemap`).
   */
  toggle: LayerToggle | 'footprint' | 'basemap' | null;
}

export interface LayerGroup {
  id: 'basemap' | 'picture' | 'truth' | 'view' | 'comms';
  title: string;
  rows: LayerRow[];
  foot?: string;
}

export interface LayersContext {
  lens: Lens;
  viewDrone: number | null;
  /** Whether the out-of-contact outlines are drawn now, and if not, why (`outlineState`, their layer's own gate): drawn when left out. */
  outlines?: GroupOutlineState;
  /** The store's Comms layer: in Truth, while on, the measured region is not drawn (`measuredRegionState`); off when left out. */
  comms?: boolean;
}

/** The data's sources: design §4.11's line. */
export const SOURCES = 'Elevation USGS 3DEP · Imagery USDA NAIP 2022 · Roads US Census TIGER/Line';
/** The documented deviation from 2525D's simulation frames (OD23; the decision number stays here, off the screen). */
export const SIMULATED = 'Every symbol is in simulation context (2525D context 2, in each SIDC). The banner marks the whole display as simulated, so no S is drawn on each symbol.';
/** Why the footprint's checkbox is off under View as: the row's caption there, and the checkbox's description (m-5). */
export const FOOTPRINT_OFF = 'Not drawn under View as: the stage shows the drone’s own coverage';
/**
 * The out-of-contact group row's caption in each state of the outline (`outlineState`, the outline layer's own gate), as
 * `FOOTPRINT_OFF` says why the footprint is off: where it is drawn and what it is, and where it is not, what marks the group
 * instead (Task 16; the Step 6 design review's answer (a)). Its count written `N`, as the map writes it (`groupLabel`).
 */
export const GROUP_OUT_CAPTIONS: Readonly<Record<GroupOutlineState, string>> = {
  drawn: "Silent drones the station's model links, ringed and labeled N OUT; top-down map only",
  tilted: 'Not drawn in 3D or on a tilted map: the badges and N OUT mark the group',
  comms: 'Not drawn while Comms is on: the badges and N OUT mark the group',
};
/**
 * The measured interference row's caption in each state of the region (`measuredRegionState`, its layer's own gate), as
 * `GROUP_OUT_CAPTIONS` words the out-of-contact outline's: what it draws, and in Truth with Comms on, that it is not drawn
 * and why (the design-lead's ruling (c)).
 */
export const MEASURED_CAPTIONS: Readonly<Record<MeasuredRegionState, string>> = {
  drawn: 'Raised receiver measurements; unsampled ground stays blank',
  comms: 'Not drawn while Comms is on: its lines would read as true links',
};
/** Why the MGRS grid's checkbox is off on a terrain with no UTM frame (a synthetic test world, E7): its row's caption there. */
export const GRID_OFF = 'No grid on this terrain: it has no UTM frame';
/**
 * What an area label says, its figure last (OD43): the drones inside the area now, the count the Areas list shows in the same
 * lens; the first area row's caption. It names no figure, which under the P1 row would read as a claim about the P1 area
 * (Task 12d fix m5).
 */
export const AREA_LABEL_CAPTION = "each area's label: its name, its priority and the drones inside it now, as the Areas list counts them";

/** A color as three.js holds it (linear light, as the shaders mix) shown as the screen shows it: `#rrggbb` in sRGB. */
const shown = (c: THREE.Color) => `#${c.getHexString()}`;
/** The context ring's lit ground: the tile's lit ground at `CONTEXT_LUMINANCE` of its linear luminance (`contextMaterial`). */
const ringGround = () => shown(new THREE.Color(COLORS.terrainLit).multiplyScalar(CONTEXT_LUMINANCE));
/** The lit ground under View as's freshest wash: toward the selection's white by `COVERAGE_WASH`, in linear light (`terrainMaterial`). */
const washedGround = () => shown(new THREE.Color(COLORS.terrainLit).lerp(new THREE.Color(COLORS.selection), COVERAGE_WASH));
/** The example identity a track caption names it by: `T039` in the operator's lenses, `D12·#26` under View as (`lensName`). */
const EXAMPLE = { origin: 12, seq: 26 };

/** A line swatch in layer style `s`, as the map draws it; a vertex-colored layer's in the ink `color` it takes. */
const line = (s: { color: string; widthPx: number; opacity: number; dash?: { on: number; gap: number } }, color = s.color): Swatch => ({ kind: 'line', color, widthPx: s.widthPx, opacity: s.opacity, dash: s.dash ?? null });
/** A hatched cell in layer style `s`, its hatch running `diagonal`'s way, as `interferenceSegments` draws that layer's. */
const hatch = (s: { color: string; widthPx: number; opacity: number }, diagonal: HatchDiagonal): Swatch => ({ kind: 'hatch', color: s.color, widthPx: s.widthPx, opacity: s.opacity, diagonal });

/**
 * Whether a row's toggle does nothing in `lens`: the footprint's, where the lens draws no footprint (`drawsFootprint`, the
 * map's own rule), as the card's Footprint control is off there (SYNC B7 (2)); the MGRS grid's on a terrain with no UTM
 * frame (`hasGrid` false: `utmFrameOf` gives none), which has no grid to draw (E7). Every other toggle acts in every lens.
 */
export function toggleOff(toggle: LayerToggle | 'footprint', lens: Lens, hasGrid = true): boolean {
  return (toggle === 'footprint' && !drawsFootprint(lens)) || (toggle === 'grid' && !hasGrid);
}

/**
 * The legend's groups for the lens shown (design §4.11): Basemap and Picture always, Truth in Truth, View as under View as.
 * Each row describes what that lens draws (Task 13 review m-3): under View as a track is named by its own identity, the
 * lost square, a station alert mark, has no row (`drawsStationAlerts`), nor have M2a's silent drone, its group's outline
 * and the mast up, which a View-as frame does not draw (M2a Task 12 review m-1), and the footprint's row says why it is off.
 * The out-of-contact group's row says where its outline is drawn, or why it is not (`ctx.outlines`; Task 16), and the
 * measured interference's row the same of its region (`ctx.comms`, through `measuredRegionState`).
 */
export function layerGroups(ctx: LayersContext): LayerGroup[] {
  const own = ctx.lens === 'view';
  const named = own ? 'named by its own identity' : 'named by station number';
  const groups: LayerGroup[] = [
    {
      id: 'basemap',
      title: 'Basemap',
      foot: SOURCES,
      rows: [
        // The ground either basemap draws reaches lit Relief at its brightest: the drape's tone tops out there (E1).
        { id: 'basemap', label: 'Relief or Imagery (B)', caption: IMAGERY_CAPTION, swatch: { kind: 'ground', color: COLORS.terrainLit }, toggle: 'basemap' },
        { id: 'contours', label: 'Contours', caption: 'every 50 m; on in Relief, off in Imagery at first', swatch: { kind: 'line', color: COLORS.contour, widthPx: LINE_PX.contour, opacity: CONTOUR_ALPHA, dash: null }, toggle: 'contours' },
        { id: 'roads', label: 'Roads', swatch: line(ROAD_STYLE), toggle: 'roads' },
        { id: 'context', label: 'Terrain beyond the exercise area', caption: 'at half brightness; nothing moves there', swatch: { kind: 'ground', color: ringGround() }, toggle: 'context' },
        // Off by default (D3); the panel shows `GRID_OFF` in its caption's place on a terrain with no UTM frame.
        { id: 'grid', label: 'MGRS grid', caption: 'on the map; 1 km, 100 m when close', swatch: line(GRID_STYLE), toggle: 'grid' },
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
        // The climb (heal console design, items 1 and 2), in the lens's own source: the station's reading of a heartbeat and
        // of its own radio, or under View as the drone's own state.
        { id: 'climbed', label: 'Climbed', caption: CLIMBED_CAPTIONS[ctx.lens === 'view' ? 'view' : 'station'], swatch: { kind: 'glyph', cell: droneCell('search', false, false, true), ink: 'friendly' }, toggle: null },
        // What a group badge counts (cold visitor #3; Task 12a item 7): the drones the label layer gives no label, inside one
        // `BADGE_BUCKET_PX` square of the screen, by task as `badgeText` writes them, shown from `BADGE_MIN` (labels.ts). The
        // head is a badge in the map's own words and the caption names every task word, so each form a badge takes reads
        // here (Task 12c review I2). The words name the square and the least, never the constants' figures (`layers.test.ts`
        // pins the least the words spell out).
        {
          id: 'badge',
          // No-break spaces hold the badge on one line, as the map draws it, so the head wraps after its colon.
          label: `Group badge: ${badgeText(2, 4).replaceAll(' ', ' ')}`,
          caption: "the drones without a label of their own inside one square of the screen, counted by task, CUSTODY, SEARCHING or IDLE, and shown from three: its figures regroup as the camera moves, and do not sum to the strip's counts",
          swatch: { kind: 'badge', text: 'N' },
          toggle: null,
        },
        { id: 'track', label: 'Track: unknown ground vehicle', caption: `filled when held (custody); ${named}, as ${lensName(own)(EXAMPLE, 39)}`, swatch: { kind: 'glyph', cell: trackCell({ held: true, high: false, mark: false }), ink: 0 }, toggle: null },
        { id: 'stale', label: 'Stale track', caption: `not measured for ${FRESH_S} s: darker, the triangle, STALE 0:12`, swatch: { kind: 'glyph', cell: trackCell({ held: true, high: false, mark: true }), ink: FRESH_S }, toggle: null },
        // The mark, by design §4's own term (Q16); the Tracks list's "Needs attention" group is the set, and keeps its name.
        { id: 'attention', label: 'Attention mark', caption: `unheld at once, short of its slots for ${ON_DELAY_S} s, or stale`, swatch: { kind: 'glyph', cell: trackCell({ held: false, high: false, mark: true }), ink: 0 }, toggle: null },
        { id: 'high', label: 'High priority', caption: 'the outer frame', swatch: { kind: 'glyph', cell: trackCell({ held: true, high: true, mark: false }), ink: 0 }, toggle: null },
        { id: 'ellipse', label: 'Area of uncertainty (2σ)', swatch: line(TRACK_STYLES.outline, COLORS.trackFresh), toggle: null },
        { id: 'leader', label: `Speed leader (${LEADER_S} s)`, swatch: line(TRACK_STYLES.leader, COLORS.trackFresh), toggle: null },
        { id: 'links', label: 'Pairing line (custody)', swatch: line(LINK_STYLES.custody), toggle: 'links' },
        { id: 'trails', label: 'Trail: the last 60 s', swatch: line(TRAIL_STYLE, COLORS.trackFresh), toggle: 'trails' },
        // Part of the trail: the trail's checkbox hides it with the rest (C13 lists trails as safe to hide; review m-1).
        { id: 'deadReckoned', label: 'Dead-reckoned since the last measurement', caption: 'dotted; shown with the trail', swatch: line(DR_STYLE, COLORS.trackStale), toggle: null },
        // What an area label's figure counts (OD43), in the Areas list's own words (`areaModel`'s `44 inside`).
        { id: 'areaP1', label: 'Watch area P1 (high)', caption: AREA_LABEL_CAPTION, swatch: line(areaStyle(2)), toggle: null },
        { id: 'areaP2', label: 'Watch area P2 (normal)', swatch: line(areaStyle(1)), toggle: null },
        { id: 'orders', label: 'Order in progress', caption: 'dashed until at the station', swatch: line(areaStyle(1, true)), toggle: null },
        {
          id: 'footprint',
          label: "The selected drone's footprint",
          ...(toggleOff('footprint', ctx.lens) ? { caption: FOOTPRINT_OFF } : {}),
          swatch: line(FOOTPRINT_STYLES.outline),
          toggle: 'footprint',
        },
        ...(drawsStationAlerts(ctx.lens)
          ? [{ id: 'lost', label: 'Lost track: its last measured position', caption: `until acknowledged, or for ${LOST_MARK_S} s`, swatch: { kind: 'glyph', cell: cellOf('lost'), ink: 'alert' }, toggle: null } satisfies LayerRow]
          : []),
        { id: 'station', label: 'Ground station: friend land installation', swatch: { kind: 'glyph', cell: cellOf('ground-station'), ink: 'friendly' }, toggle: null },
        // M2a's rows (S8), each with no toggle (C13): a silent drone, its last-heard cell in the silent tone with the
        // no-contact badge, as the lists and the card draw it; its group's outline in `GroupOutlines`' own style, its caption
        // saying where the outline is drawn now (`GROUP_OUT_CAPTIONS`, Task 16); the station's cell with the mast's badge. Only
        // in the operator's lenses, as the lost square: a View-as frame draws none of them (`frameCache.lens`; Task 12 review
        // m-1).
        ...(drawsStationAlerts(ctx.lens)
          ? ([
              { id: 'droneSilent', label: 'Drone out of contact', caption: 'Held where last heard, a darker tone, the no-contact badge, LAST 0:42', swatch: { kind: 'glyph', cell: droneCell('custody', true), ink: 'friendly-silent' }, toggle: null },
              { id: 'groupOut', label: 'Out-of-contact group', caption: GROUP_OUT_CAPTIONS[ctx.outlines ?? 'drawn'], swatch: line(OUTLINE_STYLE), toggle: null },
              { id: 'mast', label: 'Ground station, mast up', swatch: { kind: 'glyph', cell: cellOf('ground-station-mast'), ink: 'friendly' }, toggle: null },
            ] satisfies LayerRow[])
          : []),
      ],
    },
  ];
  if (ctx.lens === 'truth') {
    groups.push({
      id: 'truth',
      title: 'Truth',
      foot: "The evaluator's view of where the vehicles and drones truly are, and the true links; no SIDC: these are not operator symbols.",
      rows: [
        { id: 'ghost', label: 'Vehicle, held by a track', swatch: { kind: 'glyph', cell: cellOf('ghost'), ink: 'truth' }, toggle: null },
        { id: 'untracked', label: 'Vehicle not in the picture', swatch: { kind: 'glyph', cell: cellOf('ghost-untracked'), ink: 'truth' }, toggle: null },
        // The label stays, the name its checkbox is found by (`Show error line: vehicle to its track`); the caption names the
        // drone error lines it toggles too (M2a Task 10).
        { id: 'errorLines', label: 'Error line: vehicle to its track', caption: 'and from a drone the station does not hear to where it is held', swatch: line(ERROR_LINE_STYLE), toggle: 'errorLines' },
        // A drone the station does not hear, at its true position: no toggle, as the vehicles' ghosts have none (C13).
        { id: 'droneGhost', label: 'Drone ghost', caption: 'True position of a drone the station does not hear', swatch: { kind: 'glyph', cell: cellOf('drone-ghost'), ink: 'truth' }, toggle: null },
        { id: 'sources', label: 'Interference source', caption: 'Evaluator source and footprint at 250 m AGL', swatch: { kind: 'glyph', cell: cellOf('jammer-ghost'), ink: 'truth' }, toggle: 'sources' },
        { id: 'sourceFootprint', label: 'True interference footprint', caption: 'At 250 m AGL; shown with the source', swatch: hatch(SOURCE_FOOTPRINT_STYLE, SOURCE_FOOTPRINT_DIAGONAL), toggle: null },
      ],
    });
  }
  if (ctx.lens !== 'view') groups.push({
    id: 'comms', title: 'Comms', rows: [
      { id: 'comms', label: 'Comms (C)', caption: ctx.lens === 'truth' ? 'True radio links: one-way with a chevron, weak dotted where a drone has no healthy link, the rest only at the selected drone, cut by script broken; while on, the out-of-contact outlines and the measured interference are not drawn' : 'Station-known radio links from received reports', swatch: line(COMMS_STYLE, ctx.lens === 'truth' ? COLORS.truth : COLORS.link), toggle: 'comms' },
      { id: 'commsCues', label: 'Weak, one-way and bridge links', caption: 'Weak dotted, one-way with a chevron, bridge 3 px; other links at the selected drone', swatch: line({ ...COMMS_STYLE, widthPx: LINE_PX.radioBridge }, ctx.lens === 'truth' ? COLORS.truth : COLORS.link), toggle: null },
      // Its caption says where the region is drawn now, by its layer's own gate, as the out-of-contact group's row does.
      { id: 'interference', label: 'Interference (measured)', caption: MEASURED_CAPTIONS[measuredRegionState(ctx.lens, ctx.comms ?? false)], swatch: hatch(MEASURED_STYLE, MEASURED_DIAGONAL), toggle: 'interference' },
      { id: 'degraded', label: 'Drone radio degraded', caption: 'JAMMED or DEAF; amber only when custody depends on it', swatch: { kind: 'glyph', cell: droneCell('custody', false, 'plain'), ink: 'friendly' }, toggle: null },
    ],
  });
  if (ctx.lens === 'view') groups.push({ id: 'view', title: 'View as', rows: [{ id: 'coverage', label: coverageLegend(ctx.viewDrone), swatch: { kind: 'wash', ground: COLORS.terrainLit, washed: washedGround() }, toggle: null }] });
  return groups;
}

/**
 * The climbed row's caption by where the lens reads it: the chevron above the frame, and `RELAY` on the label of the one the
 * station hears directly.
 */
export const CLIMBED_CAPTIONS = {
  station: 'the chevron above the frame, by its last heartbeat; RELAY while the station also hears it directly',
  view: 'the chevron above the frame, by its own state; RELAY while it is its team’s relay by its own rule',
} as const;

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
  ['22 · 223', 'MGRS grid figures: kilometers (two digits) or hundreds of meters (three) east or north within the 100 km square QA'],
];
