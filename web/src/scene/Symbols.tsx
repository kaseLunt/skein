import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import {
  CLIMB_CODE,
  CONTACT,
  CONTACT_STRIDE,
  DRONE,
  DRONE_STRIDE,
  FLEET,
  FLEET_STRIDE,
  MESH,
  TRACK,
  TRACK_STRIDE,
  VEHICLE,
  VEHICLE_STRIDE,
  droneState,
} from '../transport/frame';
import { useRadio } from '../state/radio';
import { sameHover } from '../state/selection';
import { type Hover, type Lens, useStore } from '../state/store';
import type { InterferenceTruth, SessionInfo } from '../transport/types';
import { type AlertLog, type Episode, type EpisodeDetail, alertLog, custodyOpenAt, forEachLostMark } from '../ui/alerts';
import { type StageRect, stageBounds } from '../ui/layout';
import { namesNeverHeard } from '../ui/meshText';
import { MAX_NAMED } from '../ui/timelineMath';
import { reducedMotion, view } from './CameraRig';
import { MAX_GROUPS, rowActivity, rowClimb, rowSilent } from './contact';
import { heightAt } from './coords';
import { type Focus, droneRelated, focus, focusAlpha, trackRelated } from './focus';
import { type FrameCache, MAX_DRONES, MAX_TRACKS, MAX_VEHICLES, findFleet, frameCache } from './frameCache';
import { LABEL_LIFT_PX, groundOffsetInto, labeledGroup } from './groupOutlineGeometry';
import { custodiansInto, custodyDependsOn, heldInto } from './holders';
import { findTrack } from './linkSegments';
import { DRONE_CLIMBED, DRONE_DEAF, DRONE_JAMMED, DRONE_DEPENDS, DRONE_GROUPED, DRONE_RELAY, DRONE_SILENT, GHOST_UNTRACKED, MARK, MAX_LOST_MARKS, TRACK_HELD, TRACK_HIGH, TRACK_MARK, TRACK_SHORT, marks } from './marks';
import { pulsePhase } from './pace';
import { COLORS, trackColorInto } from './palette';
import { sceneStats } from './sceneStats';
import { spriteMaterial } from './spriteMaterial';
import { ATLAS_COLS, buildSymbolAtlas } from './symbolAtlas';
import { FOOT_MIN_STALK_PX, SYMBOLS, cellOf, droneCell, trackCell } from './symbolGeometry';
import { SymbolWriter } from './symbolWriter';
import { LIFT_M } from './Tracks';
import { custodyClassOf, isStale, needsMark } from './trackState';

/** Symbols draw after every line layer, over everything. */
export const SYMBOL_RENDER_ORDER = 20;
/**
 * Most symbol instances in a frame, the worst case of `writeSymbols`: a ghost for every true vehicle (one each, tracked or
 * not), the ground station, a foot and a frame for every drone, every track, the lost marks (at most `MAX_LOST_MARKS`),
 * the selected symbol drawn again with its ring, a list row's hover ring (R8, E9), the pulse of each drone a jump names
 * (R13), and Truth's ghost of every drone the station does not hear, one each (U1).
 */
export const SYMBOL_CAPACITY = MAX_VEHICLES + 1 + MAX_DRONES + MAX_TRACKS + MAX_DRONES + MAX_LOST_MARKS + 2 + 1 + MAX_NAMED + MAX_DRONES + 4;
/** How much a jump's pulse ring grows as it fades, in the symbol's boxes: from 1× its box to 1.8× (design §4.12). */
const PULSE_GROWTH = 0.8;
/**
 * A drone's CONTACT row this frame, by id (`SymbolScratch.contactById`): none (never heard), heard, silent, or silent in a
 * labeled group (`labeledGroup`, the fleet loop's `DRONE_GROUPED`).
 */
const NO_ROW = 0;
const HEARD_ROW = 1;
const SILENT_ROW = 2;
const GROUPED_ROW = 3;
/** No stage given: every point in the view counts as on it (`SymbolScratch.stage`). */
const WHOLE_VIEW: StageRect = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
/** No drone named: the frames between jumps allocate nothing. */
const NONE: readonly number[] = [];
/** The foot marks the ground under a drone, quieter than the drone itself. */
const FOOT_ALPHA = 0.8;
/** The fixed symbols' atlas cells, looked up once. */
const CELL = {
  station: cellOf('ground-station'),
  /** The station with its mast up (M2a, U12; S5): the mast in its NE slot. */
  stationMast: cellOf('ground-station-mast'),
  foot: cellOf('foot'),
  selection: cellOf('selection'),
  ghost: cellOf('ghost'),
  ghostUntracked: cellOf('ghost-untracked'),
  lost: cellOf('lost'),
  /** An out-of-contact group's label anchor: no ink, so its mark is the only thing written (`SymbolWriter.mark`). */
  groupAnchor: cellOf('group-anchor'),
  /** Truth's drone ghost (M2a, U1): the drones' arch, hollow, at a drone's true position. */
  droneGhost: cellOf('drone-ghost'),
  jammer: cellOf('jammer-ghost'),
};

/** What the map draws from the alert queue (C4): the log's episodes, the acknowledgments, and the ground under a lost mark. */
export interface AlertMarks {
  log: AlertLog;
  acks: ReadonlyMap<string, number>;
  /** The terrain height at (e, n), m: where a lost track's square stands. */
  ground: (e: number, n: number) => number;
}

/**
 * The atlas cell for track `i` of the display frame, `held` when a custody link reaches it, carrying the attention mark
 * when `mark` (the track loop decides it by the one rule, `needsMark`, the custody entry's included): the selected track's
 * redraw passes the mark the loop drew, so the ring's symbol never differs from the track's.
 */
function trackCellAt(c: FrameCache, i: number, held: boolean, mark: boolean): number {
  return trackCell({ held, high: c.tracks[i * TRACK_STRIDE + TRACK.high] === 1, mark });
}

/** `writeSymbols`' working buffers and colours, allocated once. */
export function newSymbolScratch() {
  return {
    /** Per track of the display frame: 1 when a custody link reaches it. */
    sources: null as InterferenceTruth | null,
    held: new Uint8Array(MAX_TRACKS),
    /** Per track: its custodians, handovers apart (`custodiansInto`): the short rule's count. */
    custodians: new Uint8Array(MAX_TRACKS),
    /** Per track: 1 when the loop drew its attention mark: the selected track's redraw reads it. */
    trackMarks: new Uint8Array(MAX_TRACKS),
    /**
     * Per drone id, its CONTACT row this frame: `NO_ROW` (never heard), `HEARD_ROW`, `SILENT_ROW` or `GROUPED_ROW`. Reset for
     * the frame's drones before each use: the drone ghosts' loop reads it.
     */
    contactById: new Uint8Array(MAX_DRONES + 1),
    /**
     * Per display group this frame, the fleet row of its screen-topmost member inside the visible stage (`stage`) and at
     * least `LABEL_LIFT_PX` below its top, −1 for none, and that member's screen y, CSS px: where its label anchors (design
     * batch Q6; Task 12c ruling (1)). Filled by the fleet loop.
     */
    groupRow: new Int16Array(MAX_GROUPS),
    groupY: new Float32Array(MAX_GROUPS),
    /**
     * The visible stage, CSS px from the canvas's top-left (`stageBounds`), set by `Symbols` before each `writeSymbols`, as
     * `mpp` is: a group's label anchors on a member inside it. Every point in the view until it is set.
     */
    stage: WHOLE_VIEW,
    friendly: new THREE.Color(COLORS.friendly),
    /** A drone the station does not hear (OD22, U3): the friendly hue at the silent tone. */
    silent: new THREE.Color(COLORS.friendlySilent),
    /**
     * The view's meters per CSS px and its turn this frame (`view.mpp`, `view.azimuth`: north on screen that many radians
     * clockwise from up), set by `Symbols` before each `writeSymbols`, whose parameter list B4 keeps: a group's label anchor
     * stands on its outline's top, `LABEL_LIFT_PX` up the screen from its anchor member (its badge's centre, then the pad).
     */
    mpp: 1,
    azimuth: 0,
    /** That lift this frame, m east and north (`groundOffsetInto`). */
    lift: new Float64Array(2),
    selection: new THREE.Color(COLORS.selection),
    /** A list row's hover ring (R8): the focus ring's neutral. */
    control: new THREE.Color(COLORS.control),
    truth: new THREE.Color(COLORS.truth),
    /** A lost track's square: the alert ink, the one red thing on the map (ruling 4). */
    alert: new THREE.Color(COLORS.alert),
    trackColor: new THREE.Color(),
    /** Where the selection or the hovered entity stands this frame (`anchorOf`). */
    at: { x: 0, y: 0, z: 0 } as Anchor,
    /** The frame the lost-mark writer draws into, and the ground it stands each square on (`putLost` reads them). */
    lost: { w: null as SymbolWriter | null, ground: (() => 0) as AlertMarks['ground'] },
    /** The lost-mark writer, made once, so no closure is made per frame. */
    putLost: null as ((ep: Episode) => void) | null,
  };
}

export type SymbolScratch = ReturnType<typeof newSymbolScratch>;

/** A point in three.js coordinates. */
export interface Anchor {
  x: number;
  y: number;
  z: number;
}

/** The ground station's anchor, and its mast's height, m, from the scenario (`mast.height_m`): null where it has none (M2a). */
export type StationAnchor = Anchor & { mastM: number | null };

/**
 * Where the ground station stands in three.js coordinates, lifted as a track is, on the terrain under its scenario position,
 * and its mast's height from the scenario (null without one): what `Symbols` draws it from, once per session.
 */
export function stationAnchor(session: Pick<SessionInfo, 'scenario' | 'terrain'>): StationAnchor {
  const { e, n } = session.scenario.ground_station;
  const { header, heights } = session.terrain;
  // The height as MESH's antenna carries it, a float32 (`frame.rs`): a height such as 90.1 m reads 90.0999985 m there, under
  // the f64 the scenario gives, so the antenna compared with the f64 would never reach it.
  const mast = session.scenario.mast;
  return { x: e, y: heightAt(header, heights, e, n) + LIFT_M, z: -n, mastM: mast ? Math.fround(mast.height_m) : null };
}

/**
 * Where `sel` stands in display frame `c`, written into `out` in three.js coordinates (a track or a ghost lifted by
 * `LIFT_M`, as its symbol is): its row, the fleet entry's, the track's or the vehicle's, or −1 when `c` holds it not. A
 * vehicle is held only by Truth's display frame (`vehicleCount` is 0 in the other lenses), so a ghost's hover rings nothing
 * elsewhere (E9). An area is no symbol: −1 (its outline brightens instead, `Areas`). Allocates nothing.
 */
function anchorOf(c: FrameCache, sel: Hover, out: Anchor): number {
  if (sel.kind === 'area') return -1;
  if (sel.kind === 'vehicle') {
    if (sel.v < 0 || sel.v >= c.vehicleCount) return -1;
    const o = sel.v * VEHICLE_STRIDE;
    out.x = c.vehicles[o + VEHICLE.e];
    out.y = c.vehicles[o + VEHICLE.u] + LIFT_M;
    out.z = -c.vehicles[o + VEHICLE.n];
    return sel.v;
  }
  if (sel.kind === 'drone') {
    const at = findFleet(c.fleet, c.fleetCount, sel.id);
    if (at < 0) return -1;
    const o = at * FLEET_STRIDE;
    out.x = c.fleet[o + FLEET.e];
    out.y = c.fleet[o + FLEET.u];
    out.z = -c.fleet[o + FLEET.n];
    return at;
  }
  const t = findTrack(c.tracks, c.trackCount, sel.origin, sel.seq);
  if (t < 0) return -1;
  const o = t * TRACK_STRIDE;
  out.x = c.tracks[o + TRACK.e];
  out.y = c.tracks[o + TRACK.u] + LIFT_M;
  out.z = -c.tracks[o + TRACK.n];
  return t;
}

/**
 * Whether a frame filled for `lens` draws the station's alert marks (the lost tracks' squares and the custody entries'
 * triangles): the operator's lenses do; View as does not, whose stage is one drone's own knowledge (the Lenses constraint;
 * M1.5c Task 8). The Layers panel's legend follows it (`layerGroups`).
 */
export function drawsStationAlerts(lens: Lens): boolean {
  return lens !== 'view';
}

/**
 * Put every symbol of display frame `c` through `w`, between its `begin` and `finish`, in draw
 * order (later ones on top): a truth ghost at each vehicle `c` holds that an operator track holds (only in the Truth
 * lens: see `displayFrame`), a drone ghost at the true position of each drone the station does not hear (Truth's drone
 * layer, U1; dimmed as the drone's own symbol), the ground station at `station`, each drone's foot, the frame's tracks, its
 * fleet, each labeled out-of-contact group's anchor (a mark that draws nothing, `SymbolWriter.mark`; U4), the lost marks,
 * the bold ghost of each vehicle no operator track holds (design §4.5; C9), then the selected
 * symbol again with its ring, the ring of what a list row hovers (`hover`, R8: an entity, or a ghost in Truth, E9), and last the
 * pulse of each drone a jump names (`named`, F34, R13) that the frame holds: a friendly ring at `phase` of its pulse
 * (0 at its start, 1 and over once it ends, when none is drawn), growing from the symbol's box by `PULSE_GROWTH` as it
 * fades out. With a selection (`f`), what it does not relate to is drawn at `DIM` (spec §9 rule 6), the ground station
 * among them; a tracked ghost relates to it through the track that holds its vehicle, and an untracked one never dims. At
 * most `SYMBOL_CAPACITY` instances.
 * From the alert queue (`alerts`, M1.5c Task 8; C4), read at the frame's tick in the operator's lenses alone: each track's
 * triangle once its custody entry opens (F44), and each lost track's hollow square in the alert ink at its last measured
 * position for 60 s or until acknowledged (ruling 4), after the fleet and before the selection, never dimmed.
 * Allocates nothing. M1.5c reads these parameters (sync point B4): keep them.
 */
export function writeSymbols(
  w: SymbolWriter,
  c: FrameCache,
  s: SymbolScratch,
  station: StationAnchor,
  f: Focus,
  hover: Hover | null = null,
  named: readonly number[] = NONE,
  phase = 1,
  alerts: AlertMarks | null = null,
): void {
  // What shows the selection in this frame (`Focus.shown`): a track selection's station number, wherever it is held; none
  // when the frame holds none, though the rest still dims.
  const selection = f.shown;
  // Station alerts only where the frame is the station's picture (the Lenses constraint): the lens the display frame was
  // filled for decides, as the trails read it, so the frame a switch to View as lands in draws no lost mark and no entry's
  // triangle, whatever the caller passes.
  const a = drawsStationAlerts(c.lens) ? alerts : null;
  // Tracked truth ghosts first, beneath everything, hollow, solid and gray: a vehicle the picture holds is the poorer
  // layer (spec §7.3; C9), haloed like every symbol (§9 rule 2), dimmed unless the selection relates to the track holding
  // its vehicle. The untracked ones are drawn after the picture, below. The mark carries the vehicle's index.
  for (let v = 0; v < c.vehicleCount; v++) {
    const o = v * VEHICLE_STRIDE;
    const origin = c.vehicles[o + VEHICLE.holderOrigin];
    if (origin < 0) continue;
    const related = trackRelated(f, origin, c.vehicles[o + VEHICLE.holderSeq]);
    const x = c.vehicles[o + VEHICLE.e];
    const y = c.vehicles[o + VEHICLE.u] + LIFT_M;
    const z = -c.vehicles[o + VEHICLE.n];
    w.put(x, y, z, CELL.ghost, s.truth, focusAlpha(f, related), MARK.ghost, v);
  }
  // Truth's drone ghosts (U1): each drone the station does not hear (silent, or never heard), at its true position, hollow in
  // the truth gray. Only Truth's display frame holds the drone layer (`displayFrame`), so no other lens draws one. A drone
  // with no CONTACT row is shown never heard only once MESH counts one silent, by the Drones list's rule (`namesNeverHeard`;
  // OD28, L-15): in a run's first seconds every drone is merely not heard yet. The mark carries the drone's `DRONE_GROUPED`
  // in `b`, as the drone's own mark does, so its label follows the drone's (design batch Q9), and its true height above the
  // ground in `value`, which the selected drone's ghost reads (`droneGhostLabel`).
  if (c.droneCount > 0) {
    const never = namesNeverHeard(c.mesh);
    s.contactById.fill(NO_ROW, 0, c.droneCount + 1);
    for (let i = 0; i < c.contactCount; i++) {
      const silent = rowSilent(c, i) ? (labeledGroup(c, i < c.fleetCount ? c.rowGroupIndex[i] : -1) ? GROUPED_ROW : SILENT_ROW) : HEARD_ROW;
      s.contactById[c.contact[i * CONTACT_STRIDE + CONTACT.id]] = silent;
    }
    for (let d = 0; d < c.droneCount; d++) {
      const id = d + 1;
      const row = s.contactById[id];
      if (row === HEARD_ROW || (row === NO_ROW && !never)) continue;
      const o = d * DRONE_STRIDE;
      w.put(c.drones[o + DRONE.e], c.drones[o + DRONE.u], -c.drones[o + DRONE.n], CELL.droneGhost, s.truth, focusAlpha(f, droneRelated(f, id)), MARK.droneGhost, id, row === GROUPED_ROW ? DRONE_GROUPED : 0, 0, c.droneAgl[d]);
    }
  }
  // The ground station, in every lens: its position is public mission data
  // (`MissionPublic.ground_station`) that every drone holds, so under View as it is no leak. Its mast once it is up (U12):
  // the station's antenna at the mast's height by the display frame's MESH row, which is zeros under View as, so no mast is
  // drawn there; the mark's value carries the height, which its label names (`MAST 90 M`), 0 while it is down.
  const up = station.mastM !== null && c.mesh[MESH.antenna] >= station.mastM;
  w.put(station.x, station.y, station.z, up ? CELL.stationMast : CELL.station, s.friendly, focusAlpha(f, false), MARK.station, 0, 0, 0, up ? station.mastM! : 0);

  // A foot marks the ground under a drone only where its stalk is long enough on screen to keep
  // the foot clear of the drone's frame; a silent drone's in the silent tone, as its symbol (design batch Q7).
  for (let i = 0; i < c.fleetCount; i++) {
    const o = i * FLEET_STRIDE;
    const e = c.fleet[o + FLEET.e];
    const n = c.fleet[o + FLEET.n];
    const ground = c.fleetGround[i];
    if (w.screenDistance(e, c.fleet[o + FLEET.u], -n, e, ground, -n) >= FOOT_MIN_STALK_PX) {
      w.put(e, ground, -n, CELL.foot, rowSilent(c, i) ? s.silent : s.friendly, FOOT_ALPHA * focusAlpha(f, droneRelated(f, c.fleet[o + FLEET.id])), 0);
    }
  }

  // Tracks: held when any custody link reaches them, a handover included (spec §7.2): the one rule (`heldInto`); short by
  // their custodians alone (`custodiansInto`).
  heldInto(s.held, c.tracks, c.trackCount, c.links);
  custodiansInto(s.custodians, c.tracks, c.trackCount, c.links);
  for (let i = 0; i < c.trackCount; i++) {
    const o = i * TRACK_STRIDE;
    const age = c.tracks[o + TRACK.age];
    const number = c.tracks[o + TRACK.number];
    const held = s.held[i] === 1;
    const high = c.tracks[o + TRACK.high] === 1;
    // The custody rule from its counts (`custodyClassOf`, `trackState.ts`): written once, never again here.
    const short = custodyClassOf(s.custodians[i], held, c.tracks[o + TRACK.slots]) === 'short';
    // The triangle (F44): at once while unheld, while stale, and once the custody entry has opened, read at the display
    // frame's tick (the queue's own rule, C4). A track the log has numbered nothing (0, and every track under View as) has none.
    const mark = needsMark(held, isStale(age), a !== null && number > 0 && custodyOpenAt(a.log, number, c.tick));
    s.trackMarks[i] = mark ? 1 : 0;
    trackColorInto(s.trackColor, age);
    const e = c.tracks[o + TRACK.e];
    const n = c.tracks[o + TRACK.n];
    const u = c.tracks[o + TRACK.u] + LIFT_M;
    // The label layer reads the flags, the age and the station number (F38; 0 under View as) from the mark.
    const flags = (held ? TRACK_HELD : 0) | (high ? TRACK_HIGH : 0) | (short ? TRACK_SHORT : 0) | (mark ? TRACK_MARK : 0);
    const origin = c.tracks[o + TRACK.origin];
    const seq = c.tracks[o + TRACK.seq];
    w.put(e, u, -n, trackCellAt(c, i, held, mark), s.trackColor, focusAlpha(f, trackRelated(f, origin, seq)), MARK.track, origin, seq, flags, age, number);
  }

  // The fleet where the ground station sees it (under View as, the viewed drone alone, where its
  // navigation puts it); each symbol's state is the station's: its fleet row's CONTACT activity, as
  // last heard (`rowActivity`; under View as, the viewed drone's own). A drone the station does not hear
  // (`rowSilent`; M2 §9, OD22) stays where the station last placed it, its fleet row, in its state's silent
  // cell (the no-contact badge) at the silent tone; under View as the frame holds one heard row, so none
  // is drawn silent. The mark carries the activity, the height above ground (the label's altitude
  // figure), the flags (`DRONE_SILENT`, and `DRONE_GROUPED` in a display group of two or more: the display frame's groups,
  // `collectGroups`, which `displayFrame` gathers before any layer draws, so the symbols, the outlines and the labels count
  // one set) and the heartbeat age, s (`LAST 0:42`). Each grouped drone inside the visible stage (`s.stage`), at least
  // `LABEL_LIFT_PX` below its top so the label lifted above it stays on the stage, is its group's anchor while it is the
  // screen-topmost so far (`groupRow`, design batch Q6; Task 12c ruling (1): the lift goes up the screen, so on a turned map
  // the topmost on screen, not the northmost); a group is at most `MAX_GROUPS` (`collectGroups`).
  s.groupRow.fill(-1, 0, c.groups);
  for (let i = 0; i < c.fleetCount; i++) {
    const o = i * FLEET_STRIDE;
    const id = c.fleet[o + FLEET.id];
    const activity = rowActivity(c, i);
    const silent = rowSilent(c, i);
    const g = c.rowGroupIndex[i];
    const grouped = labeledGroup(c, g);
    const radio = silent ? undefined : c.radioNodes.find((node) => node.id === id);
    const degraded = radio?.jammed || radio?.deaf;
    const depends = degraded && custodyDependsOn(id, c.links);
    // Its climb by the frame's CONTACT code (heal console design, items 1 and 2): the station's reading of its last
    // heartbeat and of its own radio; under View as, the viewed drone's own. The chevron while climbed; `RELAY` on its label
    // while it is the relay (`DRONE_RELAY`).
    const climb = rowClimb(c, i);
    const cell = droneCell(droneState(activity), silent, degraded ? depends ? 'attention' : 'plain' : false, climb !== CLIMB_CODE.none);
    const flags = (silent ? DRONE_SILENT : 0) | (grouped ? DRONE_GROUPED : 0) | (radio?.deaf ? DRONE_DEAF : 0) | (radio?.jammed ? DRONE_JAMMED : 0) | (depends ? DRONE_DEPENDS : 0) | (climb !== CLIMB_CODE.none ? DRONE_CLIMBED : 0) | (climb === CLIMB_CODE.relay ? DRONE_RELAY : 0);
    const alpha = focusAlpha(f, droneRelated(f, id));
    const e = c.fleet[o + FLEET.e];
    const n = c.fleet[o + FLEET.n];
    const u = c.fleet[o + FLEET.u];
    w.put(e, u, -n, cell, silent ? s.silent : s.friendly, alpha, MARK.drone, id, flags, activity, c.fleetAgl[i], radio?.deaf ? radio.heard_station === null ? NaN : Math.max(0, (c.tick - radio.heard_station) / c.tickHz) : c.fleet[o + FLEET.age]);
    if (grouped && w.within(e, u, -n, s.stage, LABEL_LIFT_PX) && (s.groupRow[g] < 0 || w.withinY < s.groupY[g])) {
      s.groupRow[g] = i;
      s.groupY[g] = w.withinY;
    }
  }

  // Each labeled out-of-contact group's anchor (U4): a mark that draws nothing, where its `4 OUT` label stands, on the
  // outline's top above its screen-topmost member inside the visible stage, the lift below its top (design batch Q6; Task
  // 12c ruling (1)), so the label moves only when that member leaves the stage; with none inside, above its northmost
  // overall (`groupTop`, e, n, u), off the stage and unlabeled. The outline's top there is the member's badge disc's (Task
  // 12c): `LABEL_LIFT_PX`, its badge's centre and then the pad, up the screen, turned with the map as the badge is.
  // Three.js is x = e, y = u, z = −n. The mark carries the group's label, its size, its newest heartbeat age, s, and the member
  // it stands above (0 with none inside), the first the label tries standing beside (Task 16). Under View as no row is silent,
  // so there are none.
  groundOffsetInto(s.lift, 0, LABEL_LIFT_PX, s);
  for (let g = 0; g < c.groups; g++) {
    if (!labeledGroup(c, g)) continue;
    const row = s.groupRow[g];
    const top = g * 3;
    const o = row * FLEET_STRIDE;
    const e = row >= 0 ? c.fleet[o + FLEET.e] : c.groupTop[top];
    const n = row >= 0 ? c.fleet[o + FLEET.n] : c.groupTop[top + 1];
    const u = row >= 0 ? c.fleet[o + FLEET.u] : c.groupTop[top + 2];
    w.mark(e + s.lift[0], u, -(n + s.lift[1]), CELL.groupAnchor, MARK.group, c.groupLabel[g], c.groupSize[g], c.groupAge[g], row >= 0 ? c.fleet[o + FLEET.id] : 0);
  }

  // Lost tracks (ruling 4): a hollow square at each last measured position, over the tracks, the trails and the fleet, under
  // the selection's ring. An alert: never dimmed. At most `MAX_LOST_MARKS`, the newest, so the rings after them fit; any
  // older ones due are counted (`sceneStats.lostUndrawn`), never dropped unseen. The mark carries the station number and the
  // drop's tick (its entry's key) and the last measured tick (its label's time).
  sceneStats.lostUndrawn = 0;
  if (a !== null) {
    s.lost.w = w;
    s.lost.ground = a.ground;
    s.putLost ??= (ep) => {
      const d = ep.detail as Extract<EpisodeDetail, { kind: 'lost' }>;
      s.lost.w!.put(d.last.e, s.lost.ground(d.last.e, d.last.n) + LIFT_M, -d.last.n, CELL.lost, s.alert, 1, MARK.lost, ep.number, ep.onset, 0, d.last.tick);
    };
    sceneStats.lostUndrawn = forEachLostMark(a.log, c.tick, a.acks, MAX_LOST_MARKS, s.putLost);
  }

  // Untracked vehicles (design §4.5, cold visitor #6): no operator track holds them, by the evaluator's rule. The bold cell,
  // over every picture symbol, never dimmed: the most salient mark in Truth. Each vehicle is drawn once, here or above.
  for (let v = 0; v < c.vehicleCount; v++) {
    const o = v * VEHICLE_STRIDE;
    if (c.vehicles[o + VEHICLE.holderOrigin] >= 0) continue;
    w.put(c.vehicles[o + VEHICLE.e], c.vehicles[o + VEHICLE.u] + LIFT_M, -c.vehicles[o + VEHICLE.n], CELL.ghostUntracked, s.truth, 1, MARK.ghost, v, 0, GHOST_UNTRACKED);
  }

  sceneStats.sourceMarkers = 0;
  if (c.lens === 'truth' && s.sources && s.sources.tick <= c.tick) {
    for (const source of s.sources.jammers) {
      if (!source.active) continue;
      const before = w.count;
      w.put(source.pos.e, source.pos.u + LIFT_M, -source.pos.n, CELL.jammer, s.truth, 1, MARK.jammer, source.id, 0, 0, source.power_w);
      sceneStats.sourceMarkers += w.count - before;
    }
  }

  // The selected symbol once more, over any neighbour, and its ring, last so they sit on top.
  const at = s.at;
  const row = selection ? anchorOf(c, selection, at) : -1;
  if (selection?.kind === 'drone' && row >= 0) {
    const silent = rowSilent(c, row);
    const id = c.fleet[row * FLEET_STRIDE + FLEET.id];
    const radio = silent ? undefined : c.radioNodes.find((node) => node.id === id);
    const degraded = radio?.jammed || radio?.deaf;
    const tone = degraded ? custodyDependsOn(id, c.links) ? 'attention' : 'plain' : false;
    w.put(at.x, at.y, at.z, droneCell(droneState(rowActivity(c, row)), silent, tone, rowClimb(c, row) !== CLIMB_CODE.none), silent ? s.silent : s.friendly, 1, 0);
    w.put(at.x, at.y, at.z, CELL.selection, s.selection, 1, 0);
  } else if (selection?.kind === 'track' && row >= 0) {
    trackColorInto(s.trackColor, c.tracks[row * TRACK_STRIDE + TRACK.age]);
    w.put(at.x, at.y, at.z, trackCellAt(c, row, s.held[row] === 1, s.trackMarks[row] === 1), s.trackColor, 1, 0);
    w.put(at.x, at.y, at.z, CELL.selection, s.selection, 1, 0);
  }
  // A list row's hover (R8): the entity's ring in the focus ring's neutral, never the selection's white, and none over
  // the selection's own ring; a vehicle not in the picture's at its ghost, in Truth alone, where the ghost is drawn (E9).
  const hovered = hover !== null && !(selection && sameHover(hover, selection)) && anchorOf(c, hover, at) >= 0;
  if (hovered) w.put(at.x, at.y, at.z, CELL.selection, s.control, 1, 0);
  // A jump's pulse (R13): once, over everything, in the friendly blue; unrecorded, so it is neither picked nor labeled.
  if (phase >= 1) return;
  for (let i = 0; i < named.length && i < MAX_NAMED; i++) {
    const row = findFleet(c.fleet, c.fleetCount, named[i]);
    if (row < 0) continue;
    const o = row * FLEET_STRIDE;
    w.pulse(c.fleet[o + FLEET.e], c.fleet[o + FLEET.u], -c.fleet[o + FLEET.n], CELL.selection, s.friendly, 1 - phase, 1 + PULSE_GROWTH * phase);
    sceneStats.pulsesDrawn++;
  }
}

/**
 * Every symbol in one draw call (spec §7.2, §9 rule 2), each a constant-size screen-space sprite
 * with a dark halo, written by `writeSymbols`. Where each lands on
 * screen is published in `marks` for picking and labels. Reads the display frame (`frameCache`),
 * whatever lens filled it, and projects through the camera the rig draws with (`view.camera`).
 */
export function Symbols({ session }: { session: SessionInfo }) {
  const res = useMemo(() => {
    const atlas = buildSymbolAtlas();
    const material = spriteMaterial(atlas, Math.ceil(SYMBOLS.length / ATLAS_COLS));
    const writer = new SymbolWriter(SYMBOL_CAPACITY, marks);
    const quad = new THREE.PlaneGeometry(1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex(quad.getIndex());
    geometry.setAttribute('position', quad.getAttribute('position'));
    geometry.setAttribute('anchor', writer.anchor);
    geometry.setAttribute('cell', writer.cell);
    geometry.setAttribute('tint', writer.tint);
    geometry.setAttribute('size', writer.size);
    geometry.setAttribute('alpha', writer.alpha);
    geometry.instanceCount = 0;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = SYMBOL_RENDER_ORDER;
    return { atlas, material, geometry, mesh, writer, scratch: newSymbolScratch() };
  }, []);
  useEffect(
    () => () => {
      marks.count = 0;
      res.atlas.dispose();
      res.material.dispose();
      res.geometry.dispose();
    },
    [res],
  );
  const station = useMemo(() => stationAnchor(session), [session]);
  // What the map reads of the alert queue, one object refreshed in each frame without allocating: the log as episodes
  // (grown with the store's), the acknowledgments, and the ground under a lost mark.
  const alerts = useMemo((): AlertMarks => {
    const { header, heights } = session.terrain;
    return { log: alertLog(useStore.getState().events, session.tickHz), acks: useStore.getState().acks, ground: (e, n) => heightAt(header, heights, e, n) };
  }, [session]);

  useFrame((state) => {
    const camera = view.camera;
    if (!camera) {
      // Nothing is placed on screen until the camera rig has framed the stage.
      marks.count = 0;
      res.geometry.instanceCount = 0;
      return;
    }
    const { width, height } = state.size;
    res.writer.begin(camera, width, height);
    const st = useStore.getState();
    // Passed in every lens: the lens the display frame was filled for gates it (`writeSymbols`), so a lens the store
    // switched to before the frame was filled for it draws nothing stale. Read, never written: no frame loop writes the store.
    alerts.log = alertLog(st.events, session.tickHz);
    alerts.acks = st.acks;
    // The pulse's phase on the display frame's clock (`frameCache.at`), as `keepRendering` reads it; none drawn under
    // reduced motion (design §4.12), where the named drones' labels alone show. The view's scale and turn ride on the
    // scratch, so a group's anchor stands on its outline's top, up the screen from its member, and the visible stage, so it
    // stands above one in sight (B4 keeps the parameters).
    res.scratch.sources = st.layers.sources && !st.curr?.stats.preview ? useRadio.getState().truth : null;
    res.scratch.mpp = view.mpp;
    res.scratch.azimuth = view.azimuth;
    res.scratch.stage = stageBounds;
    writeSymbols(res.writer, frameCache, res.scratch, station, focus, st.hover, st.named?.drones ?? NONE, pulsePhase(st.named, frameCache.at, reducedMotion()), alerts);
    res.geometry.instanceCount = res.writer.finish();
    res.material.uniforms.uResolution.value.set(width, height);
  });

  return <primitive object={res.mesh} />;
}
