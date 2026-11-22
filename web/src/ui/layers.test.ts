import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { PENDING_DASH_PX, areaStyle } from '../scene/Areas';
import { BOUNDARY_STYLE } from '../scene/Boundary';
import { MEASURED_DIAGONAL, MEASURED_STYLE, SOURCE_FOOTPRINT_DIAGONAL, SOURCE_FOOTPRINT_STYLE, drawsMeasuredRegion, measuredRegionState } from '../scene/InterferenceLayer';
import { COMMS_STYLE } from '../scene/Comms';
import { FOOTPRINT_STYLES } from '../scene/Footprint';
import { GRID_STYLE, gridFigure } from '../scene/grid';
import { OUTLINE_STYLE, type GroupOutlineState, TOP_DOWN_MAX_POLAR, outlineState } from '../scene/GroupOutlines';
import { TOP_DOWN } from '../scene/cameraMath';
import { LINE_PX } from '../scene/lineWidths';
import { LINK_STYLES } from '../scene/Links';
import { COLORS, CONTEXT_LUMINANCE, CONTOUR_ALPHA } from '../scene/palette';
import { IMAGERY_CAPTION } from '../scene/imagery';
import { ROAD_STYLE } from '../scene/Roads';
import { SIDC, SYMBOLS, cellOf, droneCell, trackCell } from '../scene/symbolGeometry';
import { terrainMaterial } from '../scene/terrainMaterial';
import { FRESH_S } from '../scene/trackState';
import { DR_STYLE, TRAIL_STYLE } from '../scene/Trails';
import { LEADER_S, TRACK_STYLES } from '../scene/Tracks';
import { ERROR_LINE_STYLE } from '../scene/TruthLens';
import { COVERAGE_WASH } from '../scene/terrainMaterial';
import { LOST_MARK_S, ON_DELAY_S } from './alerts';
import { altitudeFact } from './cardText';
import { dtg } from './dtg';
import { formatClock } from './format';
import { BADGE_BUCKET_PX, BADGE_MIN, areaLabelText, badgeText, droneLabel, ghostLabel, groupLabel } from './labels';
import { AREA_LABEL_CAPTION, FOOTPRINT_OFF, GLOSSARY, GRID_OFF, GROUP_OUT_CAPTIONS, LAYER_DEFAULTS, type LayerToggle, MEASURED_CAPTIONS, SIMULATED, SOURCES, type Swatch, layerGroups, toggleOff } from './layers';
import { SwatchView } from './LayersPanel';
import { areaModel } from './lists';
import { coverageLegend } from './LensSwitch';
import { mgrs } from './mgrs';
import { NIS_95 } from './nis';
import { priorityLabel } from './priority';
import { SymbolGlyph, trackInk } from './SymbolGlyph';
import { numberName, ownName } from './trackNames';

/** An sRGB channel (0–255) as linear light, and back, rounded to 8 bits: the shaders mix in linear light, the screen shows sRGB. */
const lin = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const srgb = (l: number) => Math.round(255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055));
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const toHex = (rgb: number[]) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
/** The context ring's lit ground (its shader: the tile's hillshade times `CONTEXT_LUMINANCE`, in linear light). */
const ringGround = () => toHex(hex(COLORS.terrainLit).map((v) => srgb(CONTEXT_LUMINANCE * lin(v))));
/** The lit ground under View as's freshest wash (the terrain shader: `mix(color, uWash, uWashAlpha)`, in linear light). */
const washedGround = () => toHex(hex(COLORS.terrainLit).map((v, i) => srgb(lin(v) + COVERAGE_WASH * (lin(hex(COLORS.selection)[i]) - lin(v)))));

const rows = (lens: 'picture' | 'truth' | 'view') => new Map(layerGroups({ lens, viewDrone: 6 }).flatMap((g) => g.rows).map((r) => [r.id, r]));
/** A line swatch from a layer's own style, as the map draws it: its color (or the ink a vertex-colored layer takes), width, opacity and dash. */
const line = (s: { color: string; widthPx: number; opacity: number; dash?: { on: number; gap: number } }, color = s.color): Swatch => ({ kind: 'line', color, widthPx: s.widthPx, opacity: s.opacity, dash: s.dash ?? null });

test("an honest legend: each swatch is the map's own cell or style, every row of every lens (notes §9 item 8)", () => {
  const all = new Map([...rows('truth'), ...rows('view')]);
  const want: Record<string, Swatch> = {
    // The basemap's ground: lit Relief, the brightest either basemap draws (the drape's tone tops out there; E1).
    basemap: { kind: 'ground', color: COLORS.terrainLit },
    // The contours at the width the terrain shader draws them (`LINE_PX.contour`, its falloff), not a road's.
    contours: { kind: 'line', color: COLORS.contour, widthPx: LINE_PX.contour, opacity: CONTOUR_ALPHA, dash: null },
    // The roads at the opacity their layer draws (`ROAD_STYLE`, 70 %), the boundary as its layer draws it.
    roads: line(ROAD_STYLE),
    // The ground and the wash as the shaders draw them (Task 13 review m-2): the ring's lit ground at half its linear
    // luminance; the lit ground beside it washed toward white by `COVERAGE_WASH`.
    context: { kind: 'ground', color: ringGround() },
    // The MGRS grid as its layer draws it (`GRID_STYLE`): the contour ink premixed over lit terrain, at opacity 1 (D3).
    grid: line(GRID_STYLE),
    boundary: line(BOUNDARY_STYLE),
    drone: { kind: 'glyph', cell: droneCell('custody'), ink: 'friendly' },
    handover: { kind: 'glyph', cell: droneCell('handover'), ink: 'friendly' },
    // A group badge as the label layer draws one: its words on a label's pill, its count written `N` (cold visitor #3).
    badge: { kind: 'badge', text: 'N' },
    track: { kind: 'glyph', cell: trackCell({ held: true, high: false, mark: false }), ink: 0 },
    // Stale at its first age (`FRESH_S`): the stale ink, and the triangle, which a stale track carries.
    stale: { kind: 'glyph', cell: trackCell({ held: true, high: false, mark: true }), ink: FRESH_S },
    attention: { kind: 'glyph', cell: trackCell({ held: false, high: false, mark: true }), ink: 0 },
    high: { kind: 'glyph', cell: trackCell({ held: true, high: true, mark: false }), ink: 0 },
    // The vertex-colored layers in the fresh track's ink, as the newest part of each draws.
    ellipse: line(TRACK_STYLES.outline, COLORS.trackFresh),
    leader: line(TRACK_STYLES.leader, COLORS.trackFresh),
    links: line(LINK_STYLES.custody),
    trails: line(TRAIL_STYLE, COLORS.trackFresh),
    // The dead-reckoning tail: its own dotted style (Task 12), in the stale ink it only ever takes.
    deadReckoned: line(DR_STYLE, COLORS.trackStale),
    // The areas as their layer draws them (`areaStyle`): the intent ink premixed over the lit terrain, P1 the wider.
    areaP1: line(areaStyle(2)),
    areaP2: line(areaStyle(1)),
    orders: line(areaStyle(1, true)),
    // The footprint as the map draws it: its outline's premixed ink at opacity 1 (SYNC B3), not the selection's white at 0.6.
    footprint: line(FOOTPRINT_STYLES.outline),
    lost: { kind: 'glyph', cell: cellOf('lost'), ink: 'alert' },
    station: { kind: 'glyph', cell: cellOf('ground-station'), ink: 'friendly' },
    // M2a's rows (S8): a drone the station does not hear, its silent custody cell in the silent tone; an out-of-contact
    // group's outline as `GroupOutlines` draws it; the station with its mast up; Truth's drone ghost.
    droneSilent: { kind: 'glyph', cell: droneCell('custody', true), ink: 'friendly-silent' },
    groupOut: line(OUTLINE_STYLE),
    mast: { kind: 'glyph', cell: cellOf('ground-station-mast'), ink: 'friendly' },
    ghost: { kind: 'glyph', cell: cellOf('ghost'), ink: 'truth' },
    untracked: { kind: 'glyph', cell: cellOf('ghost-untracked'), ink: 'truth' },
    errorLines: line(ERROR_LINE_STYLE),
    droneGhost: { kind: 'glyph', cell: cellOf('drone-ghost'), ink: 'truth' },
    // The true links as the Comms layer draws its solid ones (`COMMS_STYLE`, M2a Task 11).
    comms: line(COMMS_STYLE),
    commsCues: line({ ...COMMS_STYLE, widthPx: LINE_PX.radioBridge }),
    // The measured region and Truth's footprint as their layer draws them, each hatch its own way (`interferenceSegments`).
    interference: { kind: 'hatch', color: MEASURED_STYLE.color, widthPx: MEASURED_STYLE.widthPx, opacity: MEASURED_STYLE.opacity, diagonal: MEASURED_DIAGONAL },
    sources: { kind: 'glyph', cell: cellOf('jammer-ghost'), ink: 'truth' },
    sourceFootprint: { kind: 'hatch', color: SOURCE_FOOTPRINT_STYLE.color, widthPx: SOURCE_FOOTPRINT_STYLE.widthPx, opacity: SOURCE_FOOTPRINT_STYLE.opacity, diagonal: SOURCE_FOOTPRINT_DIAGONAL },
    degraded: { kind: 'glyph', cell: droneCell('custody', false, 'plain'), ink: 'friendly' },
    // A searching drone with the chevron above its frame, as the map draws a climbed one (heal console design, item 1).
    climbed: { kind: 'glyph', cell: droneCell('search', false, false, true), ink: 'friendly' },
    coverage: { kind: 'wash', ground: COLORS.terrainLit, washed: washedGround() },
  };
  expect(Object.fromEntries([...all].map(([id, r]) => [id, r.swatch]))).toEqual(want);
  // Spelled out where a value matters: the ring's ground and the wash as the map draws them (its pixels measured (38, 46, 54)
  // and (71, 79, 88) by the review), the dotted tail, and the dashed order.
  expect([ringGround(), washedGround()]).toEqual(['#262e36', '#474f58']);
  expect(all.get('deadReckoned')!.swatch).toEqual({ kind: 'line', color: COLORS.trackStale, widthPx: LINE_PX.deadReckoned, opacity: 1, dash: { on: 1.5, gap: 3 } });
  expect(all.get('orders')!.swatch).toMatchObject({ widthPx: LINE_PX.areaOutline, dash: PENDING_DASH_PX });
});

test('each swatch follows its constant: a style or width changed is the swatch changed, so no row holds a copy of a value', () => {
  type Style = { color: string; widthPx: number; opacity: number };
  const styles: [string, Style][] = [
    ['roads', ROAD_STYLE],
    ['grid', GRID_STYLE],
    ['boundary', BOUNDARY_STYLE],
    ['links', LINK_STYLES.custody],
    ['ellipse', TRACK_STYLES.outline],
    ['leader', TRACK_STYLES.leader],
    ['trails', TRAIL_STYLE],
    ['deadReckoned', DR_STYLE],
    ['footprint', FOOTPRINT_STYLES.outline],
    ['errorLines', ERROR_LINE_STYLE],
    ['comms', COMMS_STYLE],
    ['groupOut', OUTLINE_STYLE],
  ];
  for (const [id, style] of styles) {
    const was = { opacity: style.opacity, widthPx: style.widthPx };
    Object.assign(style, { opacity: 0.123, widthPx: 7.5 });
    try {
      expect(rows('truth').get(id)!.swatch, id).toMatchObject({ opacity: 0.123, widthPx: 7.5 });
    } finally {
      Object.assign(style, was);
    }
  }
  // The widths the areas and the contours take from `LINE_PX`, and the contours' ink from the palette.
  const px = LINE_PX as unknown as Record<string, number>;
  const colors = COLORS as unknown as Record<string, string>;
  const was = { contour: px.contour, high: px.areaHighOutline, low: px.areaOutline, ink: colors.contour };
  Object.assign(px, { contour: 9.5, areaHighOutline: 8.5, areaOutline: 6.5 });
  colors.contour = '#010203';
  try {
    const r = rows('picture');
    expect([r.get('contours')!.swatch, r.get('areaP1')!.swatch, r.get('areaP2')!.swatch, r.get('orders')!.swatch].map((s) => (s.kind === 'line' ? s.widthPx : null))).toEqual([9.5, 8.5, 6.5, 6.5]);
    expect(r.get('contours')!.swatch).toMatchObject({ color: '#010203' });
  } finally {
    Object.assign(px, { contour: was.contour, areaHighOutline: was.high, areaOutline: was.low });
    colors.contour = was.ink;
  }
  // No swatch field written as a literal in the legend's source (a cell, a width, an opacity, a luminance, a color).
  const source = readFileSync(new URL('./layers.ts', import.meta.url), 'utf8');
  expect(source.match(/\b(?:cell|widthPx|opacity|luminance|color)\s*:\s*['"`#\d.]/g)).toBeNull();
});

test("the contour swatch's width is the terrain shader's own falloff: the shader reads `LINE_PX.contour`, no literal of its own", () => {
  expect(LINE_PX.contour).toBe(1.5);
  const shader = terrainMaterial().fragmentShader;
  expect(shader).toContain(`smoothstep(0.0, ${LINE_PX.contour} * fwidth(f)`);
  const px = LINE_PX as unknown as Record<string, number>;
  px.contour = 2;
  try {
    // A whole width stays a GLSL float literal.
    expect(terrainMaterial().fragmentShader).toContain('smoothstep(0.0, 2.0 * fwidth(f)');
  } finally {
    px.contour = 1.5;
  }
});

test("Truth's group shows only in Truth, View as's only under View as; a toggle only where hiding is safe (C13)", () => {
  expect(layerGroups({ lens: 'picture', viewDrone: null }).map((g) => g.id)).toEqual(['basemap', 'picture', 'comms']);
  expect(layerGroups({ lens: 'truth', viewDrone: null }).map((g) => g.id)).toEqual(['basemap', 'picture', 'truth', 'comms']);
  expect(layerGroups({ lens: 'view', viewDrone: 6 }).map((g) => g.id)).toEqual(['basemap', 'picture', 'view']);
  const toggled = [...rows('truth').values()].filter((r) => r.toggle !== null).map((r) => r.id);
  expect(toggled.sort()).toEqual(['basemap', 'comms', 'context', 'contours', 'errorLines', 'footprint', 'grid', 'interference', 'links', 'roads', 'sources', 'trails']);
  // Each toggled row hides its own layer, by its own name.
  expect([...rows('truth').values()].filter((r) => r.toggle !== null).every((r) => r.toggle === r.id)).toBe(true);
  // What has no checkbox of its own: every symbol, the attention and the loss, Truth's ghosts, the boundary, the areas and
  // the orders, which the operator always sees; and the dead-reckoned tail, part of the trail, which the trail's checkbox
  // hides with it (its row says so, Task 13 review m-1; C13 lists trails as safe to hide). M2a's silent drone, its group's
  // outline, the mast and the drone ghost have none either (S8; C13): a loss of contact is never hidden.
  const fixed = ['drone', 'handover', 'badge', 'track', 'stale', 'attention', 'high', 'ellipse', 'leader', 'deadReckoned', 'lost', 'station', 'droneSilent', 'groupOut', 'mast', 'ghost', 'untracked', 'droneGhost', 'boundary', 'areaP1', 'areaP2', 'orders'];
  expect(fixed.filter((id) => rows('truth').get(id)!.toggle !== null)).toEqual([]);
  expect(rows('view').get('coverage')!.toggle).toBeNull();
  // Every layer a toggle names has its row, shown at the start (a new session too: `store.test.ts`). The basemap is the
  // store's `basemap`, not a layer toggle.
  expect(Object.keys(LAYER_DEFAULTS).sort()).toEqual(toggled.filter((id) => id !== 'footprint' && id !== 'basemap').sort());
  // Every layer on at the start but the MGRS grid and the Comms layer, each off by default (D3, design §4.4 F16; M2 §9).
  expect(Object.entries(LAYER_DEFAULTS).filter(([, on]) => !on).map(([k]) => k)).toEqual(['grid', 'comms']);
  expect([LAYER_DEFAULTS.grid, rows('picture').get('grid')!.toggle, rows('picture').get('grid')!.caption]).toEqual([false, 'grid', 'on the map; 1 km, 100 m when close']);
});

test('Comms extends the shared layer into Picture; source and footprint legend rows stay in Truth', () => {
  for (const lens of ['picture', 'truth'] as const) {
    const comms = layerGroups({ lens, viewDrone: null }).find((group) => group.id === 'comms')!;
    expect(comms.rows.map((row) => row.id)).toEqual(['comms', 'commsCues', 'interference', 'degraded']);
    expect(comms.rows[0].caption).toBe(lens === 'truth' ? 'True radio links: one-way with a chevron, weak dotted where a drone has no healthy link, the rest only at the selected drone, cut by script broken; while on, the out-of-contact outlines and the measured interference are not drawn' : 'Station-known radio links from received reports');
    expect(rows(lens).has('sources')).toBe(lens === 'truth');
    expect(rows(lens).has('sourceFootprint')).toBe(lens === 'truth');
  }
  expect(['comms', 'interference', 'sources', 'sourceFootprint'].filter((id) => rows('view').has(id))).toEqual([]);
});

test("the footprint's toggle follows the card's Footprint control by the map's own rule: off under View as, where no footprint is drawn (SYNC B7 (2))", () => {
  expect((['picture', 'truth', 'view'] as const).map((lens) => toggleOff('footprint', lens))).toEqual([false, false, true]);
  // Every other toggle acts in every lens.
  const others: LayerToggle[] = ['contours', 'roads', 'context', 'trails', 'links', 'errorLines', 'grid', 'comms'];
  expect(others.flatMap((t) => (['picture', 'truth', 'view'] as const).filter((lens) => toggleOff(t, lens)))).toEqual([]);
  // The grid's toggle does nothing on a terrain with no UTM frame (a synthetic test world, E7): its checkbox is off there,
  // and its row says why, as the footprint's does under View as.
  expect([toggleOff('grid', 'picture'), toggleOff('grid', 'picture', false), toggleOff('footprint', 'view')]).toEqual([false, true, true]);
  expect((['contours', 'roads', 'context', 'trails', 'links', 'errorLines', 'comms'] as const).filter((t) => toggleOff(t, 'picture', false))).toEqual([]);
  expect(GRID_OFF).toBe('No grid on this terrain: it has no UTM frame');
});

test("rows are named in 2525's terms (the standards rulings' legend rows): the frames by identity and dimension, the amplifiers by their own names", () => {
  const r = rows('truth');
  const named = (id: string) => [r.get(id)!.label, r.get(id)!.caption ?? null];
  expect(named('drone')[0]).toBe('Drone: friend air');
  expect(named('track')).toEqual(['Track: unknown ground vehicle', 'filled when held (custody); named by station number, as T039']);
  expect(named('ellipse')[0]).toBe('Area of uncertainty (2σ)');
  expect(named('leader')[0]).toBe(`Speed leader (${LEADER_S} s)`);
  expect(named('links')[0]).toBe('Pairing line (custody)');
  expect(named('deadReckoned')).toEqual(['Dead-reckoned since the last measurement', 'dotted; shown with the trail']);
  expect(named('lost')).toEqual(['Lost track: its last measured position', `until acknowledged, or for ${LOST_MARK_S} s`]);
  expect(named('station')[0]).toBe('Ground station: friend land installation');
  // The drone error lines join the vehicles' under the same checkbox (M2a Task 10): the label stays, the name its checkbox
  // is found by (`Show error line: vehicle to its track`), and the caption says what else it draws.
  expect(named('errorLines')).toEqual(['Error line: vehicle to its track', 'and from a drone the station does not hear to where it is held']);
  // The identities named are the SIDCs' own: friend (3) for the drone and the station, unknown (1) for the track.
  expect([SIDC.drone[3], SIDC.station[3], SIDC.track[3]]).toEqual(['3', '3', '1']);
  expect([SYMBOLS[droneCell('custody')].sidc, SYMBOLS[cellOf('ground-station')].sidc, SYMBOLS[trackCell({ held: true, high: false, mark: false })].sidc]).toEqual([SIDC.drone, SIDC.station, SIDC.track]);
  // The ages the captions give are the rules' own.
  expect(named('stale')[1]).toBe(`not measured for ${FRESH_S} s: darker, the triangle, STALE 0:12`);
  expect(named('attention')[1]).toBe(`unheld at once, short of its slots for ${ON_DELAY_S} s, or stale`);
  // The row names the mark, design §4's own term, not the set: the Tracks list's "Needs attention" group keeps its name,
  // which follows the queue's on-delay and the Alerts panel's note (Q16).
  expect(named('attention')[0]).toBe('Attention mark');
  // What a group badge counts (cold visitor #3; Task 12a item 7's finding): the drones with no label of their own in one of
  // the label layer's screen squares (`BADGE_BUCKET_PX`), by task, shown from `BADGE_MIN`, so a badge regroups as the camera
  // moves. The words name the square and the least, never the constants' figures; the least is spelled out, so it is pinned
  // here. The head is a badge as the map writes one (`badgeText`), here with two tasks, as the fit draws them.
  expect(named('badge')).toEqual([
    'Group badge: 2 CUSTODY · 4 SEARCHING',
    "the drones without a label of their own inside one square of the screen, counted by task, CUSTODY, SEARCHING or IDLE, and shown from three: its figures regroup as the camera moves, and do not sum to the strip's counts",
  ]);
  expect([BADGE_MIN, badgeText(0, BADGE_MIN)]).toEqual([3, '3 SEARCHING']);
  expect(BADGE_BUCKET_PX).toBeGreaterThan(0);
  // In the Picture group with the drones it stands for, after their three rows (the climb is the heal console's).
  expect(layerGroups({ lens: 'picture', viewDrone: null })[1].rows.slice(0, 4).map((x) => x.id)).toEqual(['drone', 'handover', 'climbed', 'badge']);
  // Nothing on the map is named as a weapon would name it (the content boundary), M2a's rows among them.
  const all = [...rows('truth').values(), ...rows('view').values()];
  expect(['droneSilent', 'groupOut', 'mast', 'droneGhost'].filter((id) => !all.some((x) => x.id === id))).toEqual([]);
  const words = all.flatMap((x) => [x.label, x.caption ?? '']).join(' ');
  expect(words).not.toMatch(/target|hostile|threat|weapon|engage|destroy|kill/i);
});

test("M2a's rows (S8): a silent drone, its group's outline and the mast up close the Picture group after the station in the operator's lenses, none under View as; the drone ghost stands before the Comms row in Truth's; none has a toggle, and a never-heard drone, which draws no symbol, has no row", () => {
  const picture = layerGroups({ lens: 'picture', viewDrone: null }).find((g) => g.id === 'picture')!;
  expect(picture.rows.map((r) => r.id).slice(-4)).toEqual(['station', 'droneSilent', 'groupOut', 'mast']);
  expect([...rows('truth').keys()].filter((id) => ['droneSilent', 'groupOut', 'mast'].includes(id))).toEqual(['droneSilent', 'groupOut', 'mast']);
  // Under View as the frame draws no station mark (`drawsStationAlerts`): no silent tone or badge, outline or mast, so no
  // row for them, as for the lost square (Task 12 review m-1). The group ends with the footprint and the station.
  expect(layerGroups({ lens: 'view', viewDrone: 6 }).find((g) => g.id === 'picture')!.rows.map((r) => r.id).slice(-2)).toEqual(['footprint', 'station']);
  expect(['droneSilent', 'groupOut', 'mast'].filter((id) => rows('view').has(id))).toEqual([]);
  const truth = layerGroups({ lens: 'truth', viewDrone: null }).find((g) => g.id === 'truth')!;
  expect(truth.rows.map((r) => r.id)).toEqual(['ghost', 'untracked', 'errorLines', 'droneGhost', 'sources', 'sourceFootprint']);
  // Only Truth lists the drone ghost.
  expect([rows('picture').has('droneGhost'), rows('view').has('droneGhost')]).toEqual([false, false]);
  const r = rows('truth');
  const said = (id: string) => [r.get(id)!.label, r.get(id)!.caption ?? null, r.get(id)!.toggle];
  expect(said('droneSilent')).toEqual(['Drone out of contact', 'Held where last heard, a darker tone, the no-contact badge, LAST 0:42', null]);
  expect(said('groupOut')).toEqual(['Out-of-contact group', "Silent drones the station's model links, ringed and labeled N OUT; top-down map only", null]);
  expect(said('mast')).toEqual(['Ground station, mast up', null, null]);
  expect(said('droneGhost')).toEqual(['Drone ghost', 'True position of a drone the station does not hear', null]);
  // The amplifiers the captions spell are the map's own (`droneLabel`'s and `groupLabel`'s), its count written `N`.
  expect(r.get('droneSilent')!.caption!.endsWith(droneLabel(12, 0, 250, 'mid', 42)!.line2)).toBe(true);
  expect(r.get('groupOut')!.caption!).toContain(groupLabel(4, 42).line1.replace('4', 'N'));
  // The never-heard drone (OD28) has no CONTACT or FLEET row, so no symbol: no row names it.
  expect(JSON.stringify(layerGroups({ lens: 'truth', viewDrone: null }))).not.toMatch(/NO REPORT|never heard/i);
});

test("the out-of-contact group's row says where its outline is drawn, by the outline layer's own gate (`outlineState`): ringed on the top-down map, and what marks the group in 3D, on a tilted map and in Truth with Comms on (Task 16; the Step 6 design review's answer (a))", () => {
  const caption = (lens: 'picture' | 'truth', outlines?: GroupOutlineState) =>
    layerGroups({ lens, viewDrone: null, outlines })
      .find((g) => g.id === 'picture')!
      .rows.find((x) => x.id === 'groupOut')!.caption;
  const drawn = "Silent drones the station's model links, ringed and labeled N OUT; top-down map only";
  const tilted = 'Not drawn in 3D or on a tilted map: the badges and N OUT mark the group';
  const comms = 'Not drawn while Comms is on: the badges and N OUT mark the group';
  for (const lens of ['picture', 'truth'] as const) {
    expect([caption(lens), caption(lens, 'drawn'), caption(lens, 'tilted'), caption(lens, 'comms')], lens).toEqual([drawn, drawn, tilted, comms]);
  }
  expect(GROUP_OUT_CAPTIONS).toEqual({ drawn, tilted, comms });
  // Each state as the gate gives it, the gate the outline layer draws by: the map straight down draws, in Picture whatever the
  // Comms layer and in Truth with it off; 3D, any tilt past the rig's rest, and Truth with Comms on do not.
  const state = (mode: 'map' | '3d', polar: number, lens: 'picture' | 'truth', on: boolean) => outlineState(mode, polar, lens, on);
  expect([state('map', TOP_DOWN, 'picture', false), state('map', TOP_DOWN, 'picture', true), state('map', TOP_DOWN_MAX_POLAR, 'truth', false)]).toEqual(['drawn', 'drawn', 'drawn']);
  expect([state('3d', TOP_DOWN, 'picture', false), state('map', TOP_DOWN_MAX_POLAR + 1e-12, 'picture', false), state('map', 0.5, 'truth', false)]).toEqual(['tilted', 'tilted', 'tilted']);
  expect(state('map', TOP_DOWN, 'truth', true)).toBe('comms');
  // Tilted and under Truth's Comms both: the tilt's words, since turning Comms off would draw nothing.
  expect(state('3d', TOP_DOWN, 'truth', true)).toBe('tilted');
  // Every caption names the group's mark as the map writes it, its count `N`.
  for (const words of Object.values(GROUP_OUT_CAPTIONS)) expect(words).toContain(groupLabel(4, 42).line1.replace('4', 'N'));
});

test("the measured interference gives way to the true links as the out-of-contact outlines do: not drawn, nor labeled, in Truth while Comms is on, and its row says so, by the layer's own gate (`measuredRegionState`; the design-lead's ruling (c))", () => {
  const row = (lens: 'picture' | 'truth', comms?: boolean) =>
    layerGroups({ lens, viewDrone: null, comms })
      .find((g) => g.id === 'comms')!
      .rows.find((x) => x.id === 'interference')!;
  const drawn = 'Raised receiver measurements; unsampled ground stays blank';
  const comms = 'Not drawn while Comms is on: its lines would read as true links';
  expect(MEASURED_CAPTIONS).toEqual({ drawn, comms });
  // Picture keeps it whatever the Comms layer: there its hatch tells the region from the station-known links.
  expect([row('picture').caption, row('picture', false).caption, row('picture', true).caption]).toEqual([drawn, drawn, drawn]);
  expect([row('truth').caption, row('truth', false).caption, row('truth', true).caption]).toEqual([drawn, drawn, comms]);
  // Its checkbox stays: the operator's choice holds for when Comms goes off.
  expect(row('truth', true).toggle).toBe('interference');
  // The gate, as the layer and its label draw by: the outline's own words for Truth with Comms on.
  expect([measuredRegionState('picture', false), measuredRegionState('picture', true), measuredRegionState('truth', false), measuredRegionState('truth', true)]).toEqual(['drawn', 'drawn', 'drawn', 'comms']);
  expect(measuredRegionState('truth', true)).toBe(outlineState('map', TOP_DOWN, 'truth', true));
  const draws = (lens: 'picture' | 'truth' | 'view', interference: boolean, comms: boolean) => drawsMeasuredRegion(lens, { interference, comms });
  expect([draws('picture', true, false), draws('picture', true, true), draws('truth', true, false)]).toEqual([true, true, true]);
  // Not with its layer off, never under View as, and not in Truth with Comms on.
  expect([draws('picture', false, false), draws('truth', false, false), draws('view', true, false), draws('view', true, true), draws('truth', true, true)]).toEqual([false, false, false, false, false]);
  // Truth's Comms row names both it gives way over.
  const truthComms = layerGroups({ lens: 'truth', viewDrone: null }).find((g) => g.id === 'comms')!.rows[0].caption;
  expect(truthComms).toBe('True radio links: one-way with a chevron, weak dotted where a drone has no healthy link, the rest only at the selected drone, cut by script broken; while on, the out-of-contact outlines and the measured interference are not drawn');
});

test("each hatched swatch draws its layer's own diagonal: the measured region's strokes rise left to right, south-west to north-east, Truth's footprint's fall, north-west to south-east, in the same frame", () => {
  const r = rows('truth');
  const path = (id: string) => /<path\b[^>]*\bd="([^"]*)"/.exec(renderToStaticMarkup(createElement(SwatchView, { s: r.get(id)!.swatch })))![1];
  /** The frame (its first subpath) and each stroke's run across and up the screen: y grows down, so north is −y. */
  const read = (d: string) => {
    const [frame, ...strokes] = d.split(/\s(?=M)/);
    return { frame, slopes: strokes.map((s) => s.match(/-?\d+(?:\.\d+)?/g)!.map(Number)).map(([x0, y0, x1, y1]) => Math.sign((x1 - x0) * (y0 - y1))) };
  };
  const measured = read(path('interference'));
  const footprint = read(path('sourceFootprint'));
  expect(measured.frame).toBe(footprint.frame);
  expect(measured.slopes.length).toBeGreaterThan(0);
  expect(footprint.slopes).toHaveLength(measured.slopes.length);
  // East and north together (rising), or east and south (falling).
  expect(new Set(measured.slopes)).toEqual(new Set([1]));
  expect(new Set(footprint.slopes)).toEqual(new Set([-1]));
  expect([MEASURED_DIAGONAL, SOURCE_FOOTPRINT_DIAGONAL]).toEqual(['sw-ne', 'nw-se']);
});

test("the first area row says what an area label's figure counts, the drones inside, in the Areas list's own words, in every lens (OD43)", () => {
  for (const lens of ['picture', 'truth', 'view'] as const) expect([rows(lens).get('areaP1')!.caption, rows(lens).get('areaP2')!.caption]).toEqual([AREA_LABEL_CAPTION, undefined]);
  // Under the P1 row, no figure that could read as a claim about the P1 area (Task 12d fix m5): the count in the list's words.
  expect(AREA_LABEL_CAPTION).toBe("each area's label: its name, its priority and the drones inside it now, as the Areas list counts them");
  expect(AREA_LABEL_CAPTION).not.toMatch(/\d/);
  // The label's figure and the list's words for it are one count: `… · 44` on the map, `44 inside` in the list (`areaModel`).
  expect(areaLabelText('Highway corridor · P2', 44, false).line1.endsWith(' · 44')).toBe(true);
  const polygon = [{ e: 0, n: 0 }, { e: 10, n: 0 }, { e: 10, n: 10 }];
  expect(areaModel([{ area: { name: 'Highway corridor', priority: 1, polygon }, state: 'scenario' }], [44]).groups[0].rows[0].aside).toBe('44 inside');
});

test("the group badge's row covers every form a badge takes: each task word `badgeText` writes is in its words, and its figures are tied to no one count (Task 12c review I2)", () => {
  const badge = rows('picture').get('badge')!;
  const words = `${badge.label} ${badge.caption ?? ''}`;
  // Every task word a badge can carry, as the map writes it: one drone of each task.
  const tasks = badgeText(1, 1, 1).match(/[A-Z]{2,}/g);
  expect(tasks).toEqual(['CUSTODY', 'SEARCHING', 'IDLE']);
  expect(tasks!.filter((t) => !words.includes(t)), 'task words the row does not name').toEqual([]);
  // Its figures regroup, so they stand beside none of the strip's counts, the search count no more than another.
  expect(words).not.toMatch(/search count/);
});

test('the Picture group ends with the simulation note, the Basemap group with the sources; View as repeats its coverage legend; no internal decision number on screen (Task 13 review m-4)', () => {
  for (const lens of ['picture', 'truth', 'view'] as const) {
    const groups = layerGroups({ lens, viewDrone: 6 });
    expect(groups.find((g) => g.id === 'basemap')!.foot).toBe(SOURCES);
    expect(groups.find((g) => g.id === 'picture')!.foot).toBe(SIMULATED);
    // The project's decision numbers (OD23) stay in the code's comments: they mean nothing on a C2 display.
    expect(JSON.stringify([groups, GLOSSARY])).not.toMatch(/\bOD\d+\b/);
  }
  // Truth's foot names all it shows: the vehicles and the drones where they truly are, and the true links (M2a Tasks 10, 11).
  expect(layerGroups({ lens: 'truth', viewDrone: null }).find((g) => g.id === 'truth')!.foot).toBe(
    "The evaluator's view of where the vehicles and drones truly are, and the true links; no SIDC: these are not operator symbols.",
  );
  expect(SOURCES).toBe('Elevation USGS 3DEP · Imagery USDA NAIP 2022 · Roads US Census TIGER/Line');
  expect(SIMULATED).toBe('Every symbol is in simulation context (2525D context 2, in each SIDC). The banner marks the whole display as simulated, so no S is drawn on each symbol.');
  // Every SIDC is in simulation context, as the note says.
  expect(Object.values(SIDC).every((s) => s[2] === '2')).toBe(true);
  expect(rows('view').get('coverage')!.label).toBe(coverageLegend(6));
});

test('the Basemap group opens on Relief or Imagery, and ends with every source (design §4.11; D1)', () => {
  const basemap = layerGroups({ lens: 'picture', viewDrone: null })[0];
  expect([basemap.rows[0].id, basemap.rows[0].toggle, basemap.foot]).toEqual(['basemap', 'basemap', 'Elevation USGS 3DEP · Imagery USDA NAIP 2022 · Roads US Census TIGER/Line']);
  expect(basemap.rows[0].caption).toBe(IMAGERY_CAPTION);
  // The MGRS grid's row after the context's (D3): the ground's own structure first, then the grid over it, then the boundary.
  expect(basemap.rows.map((r) => r.id)).toEqual(['basemap', 'contours', 'roads', 'context', 'grid', 'boundary']);
  expect(basemap.rows.find((r) => r.id === 'grid')!.label).toBe('MGRS grid');
  // The contours' default per basemap, in words that stay true once the operator changes them (E6; m-8).
  expect(rows('picture').get('contours')!.caption).toBe('every 50 m; on in Relief, off in Imagery at first');
});

test("under View as the Picture group describes what that lens draws (Task 13 review m-3; the Lenses constraint): tracks named by their own identity, no lost square, the footprint's reason in words", () => {
  const [picture, truth, view] = [rows('picture'), rows('truth'), rows('view')];
  // Named as the lens names a track (`lensName`): by station number in the operator's lenses, by identity under View as.
  expect(view.get('track')!.caption).toBe("filled when held (custody); named by its own identity, as D12·#26");
  expect([picture.get('track')!.caption, truth.get('track')!.caption]).toEqual(Array(2).fill('filled when held (custody); named by station number, as T039'));
  // The lost square is the station's alert mark, never drawn from a View-as frame (`drawsStationAlerts`).
  expect([picture.has('lost'), truth.has('lost'), view.has('lost')]).toEqual([true, true, false]);
  // The footprint's checkbox is off under View as, and its row says why in words a keyboard reaches (m-5).
  expect(view.get('footprint')!.caption).toBe(FOOTPRINT_OFF);
  expect([picture.get('footprint')!.caption, truth.get('footprint')!.caption]).toEqual([undefined, undefined]);
  expect(FOOTPRINT_OFF).toMatch(/^Not drawn under View as/);
  // No row, caption or foot names a track by number under View as: only the glossary's fixed example may (its own selector).
  expect(JSON.stringify(layerGroups({ lens: 'view', viewDrone: 6 }))).not.toMatch(/\bT\d{3}\b/);
});

test('the glossary defines every abbreviation and code the view shows (1472H §5.17.14.2.7)', () => {
  expect(GLOSSARY.map(([term]) => term)).toEqual(['T039', 'D12·#26', 'V4', 'GS', 'AGL · MSL', 'P1 · P2', '2σ', 'NIS', 'T+05:10', '301405Z SEP 26', 'SIDC', 'MGRS', '22 · 223']);
  expect(GLOSSARY.every(([, what]) => what.length > 10)).toBe(true);
});

test("each glossary example is written as the view writes it, by the view's own formatters, so the glossary cannot drift from the screen", () => {
  const term = new Map(GLOSSARY);
  expect([numberName(39), ownName({ origin: 12, seq: 26 }), ghostLabel(3).line1, ownName({ origin: 0, seq: 1 }).split('·')[0]]).toEqual(['T039', 'D12·#26', 'V4', 'GS']);
  expect(altitudeFact(249, 861)).toBe('249 m AGL · 861 m MSL');
  expect(`${priorityLabel(2)} · ${priorityLabel(1)}`).toBe('P1 · P2');
  expect(formatClock(3100, 10)).toBe('T+05:10');
  expect(dtg(Date.UTC(2026, 8, 30, 13, 59, 50), 3100, 10)).toBe('301405Z SEP 26');
  // The figures the definitions give: the 2σ area's share of a 2-D normal, the NIS bound, an MGRS reference's form.
  expect(term.get('2σ')).toContain(`about ${Math.round(100 * (1 - Math.exp(-2)))} %`);
  expect(term.get('NIS')).toContain(`${NIS_95.toFixed(2)} is its 95 % bound`);
  const example = /\d{1,2}[C-X] [A-Z]{2} \d{4} \d{4}/;
  expect(term.get('MGRS')).toMatch(example);
  expect(mgrs(722_310, 4_034_500, 11, 36.4)).toMatch(new RegExp(`^${example.source}$`));
  // The grid's figures as its labels write them (D3): a kilometer's two digits, a hundred meters' three.
  expect(`${gridFigure(722_000, 1000)} · ${gridFigure(722_300, 100)}`).toBe('22 · 223');
  expect(term.get('22 · 223')).toMatch(/two digits.*three/);
});

test("a swatch drawn by the map's own shapes: a glyph is SymbolGlyph's cell in its ink; a line its style's stroke; a dash drops its round caps, so the dead-reckoned tail draws dotted, 1.5 px dots 3 px apart", () => {
  const draw = (s: Swatch) => renderToStaticMarkup(createElement(SwatchView, { s }));
  const attrs = (markup: string) => Object.fromEntries([...(/<line\b([^>]*)\/?>/.exec(markup)?.[1] ?? '').matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k, v]));
  const r = rows('truth');
  // The dotted tail, as the map's dashed lines draw (`WideLineStyle.dash`: dashes discard their round caps).
  const dr = attrs(draw(r.get('deadReckoned')!.swatch));
  expect([dr.stroke, dr['stroke-width'], dr['stroke-opacity'], dr['stroke-dasharray'], dr['stroke-linecap']]).toEqual([COLORS.trackStale, '1.5', '1', '1.5 3', 'butt']);
  expect(attrs(draw(r.get('orders')!.swatch))['stroke-dasharray']).toBe(`${PENDING_DASH_PX.on} ${PENDING_DASH_PX.gap}`);
  // A solid line: no dash, round caps, its style's ink, width and opacity.
  const link = attrs(draw(r.get('links')!.swatch));
  expect([link.stroke, link['stroke-width'], link['stroke-opacity'], link['stroke-dasharray'], link['stroke-linecap']]).toEqual([COLORS.friendly, String(LINE_PX.link), String(LINK_STYLES.custody.opacity), undefined, 'round']);
  // A glyph: the list's own SymbolGlyph, a track's age in the map's two age inks.
  const glyph = (id: string, ink: string) => expect(draw(r.get(id)!.swatch)).toBe(renderToStaticMarkup(createElement(SymbolGlyph, { cell: (r.get(id)!.swatch as { cell: number }).cell, ink })));
  glyph('stale', trackInk(FRESH_S));
  glyph('track', trackInk(0));
  glyph('lost', 'alert');
  // A silent drone's glyph in its own tone, passed to `SymbolGlyph` as it is (M2a), as the lists and the card draw it.
  glyph('droneSilent', 'friendly-silent');
  glyph('droneGhost', 'truth');
  expect([trackInk(FRESH_S), trackInk(0)]).toEqual([COLORS.trackStale, COLORS.trackFresh]);
  // The context ground and the wash in the colors the shaders give them: one ground, and the lit ground beside it washed.
  expect(draw(r.get('context')!.swatch)).toBe(`<span class="swatch ground" style="background:${ringGround()}" aria-hidden="true"></span>`);
  expect(draw(rows('view').get('coverage')!.swatch)).toBe(`<span class="swatch wash" style="background:linear-gradient(90deg, ${COLORS.terrainLit} 50%, ${washedGround()} 50%)" aria-hidden="true"></span>`);
  // A group badge: its count on a label's pill, styled as the map's labels are (`.swatch.badge`, app.css).
  expect(draw(r.get('badge')!.swatch)).toBe('<span class="swatch badge" aria-hidden="true">N</span>');
});

test("each toggled layer reads its own toggle in its frame loop (C13): the terrain's contours, the roads, the context ring, the links, Truth's error lines, both trail layers, the MGRS grid, the measured interference and the Comms layer, which the display frame reads and the outlines and the measured interference give way to", () => {
  const noise = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g;
  const code = (f: string) => readFileSync(new URL(`../scene/${f}`, import.meta.url), 'utf8').replace(noise, ' ');
  const reads: [string, LayerToggle][] = [
    ['Terrain.tsx', 'contours'],
    ['Roads.tsx', 'roads'],
    ['ContextTerrain.tsx', 'context'],
    ['Links.tsx', 'links'],
    ['TruthLens.tsx', 'errorLines'],
    ['Trails.tsx', 'trails'],
    ['MgrsGrid.tsx', 'grid'],
    // The true links reach the display frame only in Truth with the layer on (`displayFrame`), and the out-of-contact outlines
    // give way to them there (the design-lead's ruling (c), M2a Task 11).
    ['frameCache.ts', 'comms'],
    ['GroupOutlines.tsx', 'comms'],
    // The measured region, its own layer, gives way to the true links as the outlines do.
    ['InterferenceLayer.tsx', 'interference'],
    ['InterferenceLayer.tsx', 'comms'],
  ];
  for (const [file, toggle] of reads) expect(code(file), file).toMatch(new RegExp(`\\blayers\\.${toggle}\\b`));
  // None writes the store: a layer reads, the panel's checkbox writes (`toggleLayer`).
  for (const [file] of reads) expect(code(file).match(/\btoggleLayer\b|\bsetState\b/g), file).toBeNull();
});
