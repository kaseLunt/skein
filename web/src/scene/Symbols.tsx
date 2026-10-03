import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import {
  DRONE,
  DRONE_STRIDE,
  FLEET,
  FLEET_STRIDE,
  TRACK,
  TRACK_STRIDE,
  VEHICLE,
  VEHICLE_STRIDE,
  droneState,
} from '../transport/frame';
import { sameSelection } from '../state/selection';
import { type Selection, useStore } from '../state/store';
import type { InterferenceTruth, SessionInfo } from '../transport/types';
import { useRadio } from '../state/radio';
import { custodyDependsOn, fleetAge, radioCondition } from './radio';
import { MAX_NAMED } from '../ui/timelineMath';
import { reducedMotion, view } from './CameraRig';
import { heightAt } from './coords';
import { type Focus, droneRelated, focus, focusAlpha, trackRelated } from './focus';
import { type FrameCache, MAX_DRONES, MAX_TRACKS, MAX_VEHICLES, findFleet, frameCache } from './frameCache';
import { heldInto } from './holders';
import { findTrack } from './linkSegments';
import { MARK, TRACK_HELD, TRACK_HIGH, marks } from './marks';
import { pulsePhase } from './pace';
import { COLORS, trackColorInto } from './palette';
import { sceneStats } from './sceneStats';
import { spriteMaterial } from './spriteMaterial';
import { ATLAS_COLS, buildSymbolAtlas } from './symbolAtlas';
import { FOOT_MIN_STALK_PX, SYMBOLS, cellOf, droneCell, radioDroneCell, trackCell } from './symbolGeometry';
import { SymbolWriter } from './symbolWriter';
import { LIFT_M } from './Tracks';
import { isStale } from './trackState';

/** Symbols draw after every line layer, over everything. */
export const SYMBOL_RENDER_ORDER = 20;
/**
 * Most symbol instances in a frame, the worst case of `writeSymbols`: a ghost for every true
 * vehicle, the ground station, a foot and a frame for every drone, every track, the selected
 * symbol drawn again with its ring, a list row's hover ring (R8), and the pulse of each drone a jump names (R13).
 */
export const SYMBOL_CAPACITY = MAX_VEHICLES + 1 + MAX_DRONES + MAX_TRACKS + MAX_DRONES * 2 + 3 + 1 + MAX_NAMED + 4;
/** How much a jump's pulse ring grows as it fades, in the symbol's boxes: from 1× its box to 1.8× (design §4.12). */
const PULSE_GROWTH = 0.8;
/** No drone named: the frames between jumps allocate nothing. */
const NONE: readonly number[] = [];
/** The foot marks the ground under a drone, quieter than the drone itself. */
const FOOT_ALPHA = 0.8;
/** The fixed symbols' atlas cells, looked up once. */
const CELL = { station: cellOf('ground-station'), foot: cellOf('foot'), selection: cellOf('selection'), ghost: cellOf('ghost') };

/**
 * Drone `id`'s activity code in the display frame (drones are listed in id order from 1): drone
 * from station heartbeats in Picture and Truth; under View as, the viewed drone's own activity.
 */
function activityOf(c: FrameCache, id: number): number {
  const d = id - 1;
  return d >= 0 && d < c.droneCount ? c.drones[d * DRONE_STRIDE + DRONE.activity] : 0;
}

/** The atlas cell for drone `id`'s activity in the display frame (see `activityOf`). */
function droneCellOf(c: FrameCache, id: number): number {
  return droneCell(droneState(activityOf(c, id)));
}

/** The atlas cell for track `i` of the display frame, `held` when a custody link reaches it, stale by the one predicate. */
function trackCellAt(c: FrameCache, i: number, held: boolean): number {
  const o = i * TRACK_STRIDE;
  return trackCell(held, isStale(c.tracks[o + TRACK.age]), c.tracks[o + TRACK.high] === 1);
}

/** `writeSymbols`' working buffers and colours, allocated once. */
export function newSymbolScratch() {
  return {
    /** Per track of the display frame: 1 when a custody link reaches it. */
    held: new Uint8Array(MAX_TRACKS),
    friendly: new THREE.Color(COLORS.friendly),
    selection: new THREE.Color(COLORS.selection),
    /** A list row's hover ring (R8): the focus ring's neutral. */
    control: new THREE.Color(COLORS.control),
    attention: new THREE.Color(COLORS.attention),
    truth: new THREE.Color(COLORS.truth),
    trackColor: new THREE.Color(),
    /** Where the selection or the hovered entity stands this frame (`anchorOf`). */
    at: { x: 0, y: 0, z: 0 } as Anchor,
  };
}

export type SymbolScratch = ReturnType<typeof newSymbolScratch>;

/** A point in three.js coordinates. */
export interface Anchor {
  x: number;
  y: number;
  z: number;
}

/**
 * Where `sel` stands in display frame `c`, written into `out` in three.js coordinates (a track lifted by `LIFT_M`, as its
 * symbol is): its row, the fleet entry's or the track's, or −1 when `c` holds it not. Allocates nothing.
 */
function anchorOf(c: FrameCache, sel: Selection, out: Anchor): number {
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
 * Put every symbol of display frame `c` through `w`, between its `begin` and `finish`, in draw
 * order (later ones on top): a truth ghost at each vehicle `c` holds (only in the Truth lens: see
 * `displayFrame`), the ground station at `station`, each drone's foot, the frame's tracks, its
 * fleet, then the selected symbol again with its ring, the ring of what a list row hovers (`hover`, R8), and last the
 * pulse of each drone a jump names (`named`, F34, R13) that the frame holds: a friendly ring at `phase` of its pulse
 * (0 at its start, 1 and over once it ends, when none is drawn), growing from the symbol's box by `PULSE_GROWTH` as it
 * fades out. With a selection (`f`), what it does not relate to is drawn at `DIM` (spec §9 rule 6), the ground station
 * among them; a ghost relates to it through the track that holds its vehicle. At most `SYMBOL_CAPACITY` instances.
 * Allocates nothing. M1.5c reads these parameters (sync point B4): keep them.
 */
export function writeSymbols(
  w: SymbolWriter,
  c: FrameCache,
  s: SymbolScratch,
  station: Anchor,
  f: Focus,
  hover: Selection | null = null,
  named: readonly number[] = NONE,
  phase = 1,
  jammers: InterferenceTruth['jammers'] = [],
): void {
  const selection = f.selection;
  for (const j of jammers) if(j.active) w.put(j.pos.e,j.pos.u,-j.pos.n,cellOf('jammer-ghost'),s.truth,1,MARK.jammer,j.id,0,0,j.power_w);
  // Truth ghosts first, beneath everything, hollow, dashed and grey: the evaluator's view is the
  // poorer layer (spec §7.3), haloed like every symbol (§9 rule 2). The mark carries the
  // vehicle's index and whether the selection relates to it.
  for (let v = 0; v < c.vehicleCount; v++) {
    const o = v * VEHICLE_STRIDE;
    const origin = c.vehicles[o + VEHICLE.holderOrigin];
    const related = origin >= 0 && trackRelated(f, origin, c.vehicles[o + VEHICLE.holderSeq]);
    const x = c.vehicles[o + VEHICLE.e];
    const y = c.vehicles[o + VEHICLE.u] + LIFT_M;
    const z = -c.vehicles[o + VEHICLE.n];
    w.put(x, y, z, CELL.ghost, s.truth, focusAlpha(f, related), MARK.ghost, v, 0, related ? 1 : 0);
  }
  // The ground station, in every lens: its position is public mission data
  // (`MissionPublic.ground_station`) that every drone holds, so under View as it is no leak.
  w.put(station.x, station.y, station.z, CELL.station, s.friendly, focusAlpha(f, false), MARK.station);

  // A foot marks the ground under a drone only where its stalk is long enough on screen to keep
  // the foot clear of the drone's frame.
  for (let i = 0; i < c.fleetCount; i++) {
    const o = i * FLEET_STRIDE;
    const e = c.fleet[o + FLEET.e];
    const n = c.fleet[o + FLEET.n];
    const ground = c.fleetGround[i];
    if (w.screenDistance(e, c.fleet[o + FLEET.u], -n, e, ground, -n) >= FOOT_MIN_STALK_PX) {
      w.put(e, ground, -n, CELL.foot, s.friendly, FOOT_ALPHA * focusAlpha(f, droneRelated(f, c.fleet[o + FLEET.id])), 0);
    }
  }

  // Tracks: held when any custody link reaches them, a handover included (spec §7.2): the one rule (`heldInto`).
  heldInto(s.held, c.tracks, c.trackCount, c.links);
  for (let i = 0; i < c.trackCount; i++) {
    const o = i * TRACK_STRIDE;
    const age = c.tracks[o + TRACK.age];
    trackColorInto(s.trackColor, age);
    const e = c.tracks[o + TRACK.e];
    const n = c.tracks[o + TRACK.n];
    const u = c.tracks[o + TRACK.u] + LIFT_M;
    const held = s.held[i] === 1;
    // The label layer reads the flags, the age and the station number (F38; 0 under View as) from the mark.
    const flags = (held ? TRACK_HELD : 0) | (c.tracks[o + TRACK.high] === 1 ? TRACK_HIGH : 0);
    const cell = trackCellAt(c, i, held);
    const origin = c.tracks[o + TRACK.origin];
    const seq = c.tracks[o + TRACK.seq];
    w.put(e, u, -n, cell, s.trackColor, focusAlpha(f, trackRelated(f, origin, seq)), MARK.track, origin, seq, flags, age, c.tracks[o + TRACK.number]);
  }

  // The fleet where the ground station sees it (under View as, the viewed drone alone, where its
  // navigation puts it); each symbol's state comes from the heartbeat in the operator lenses.
  // The mark carries that activity and the height above ground, the label's
  // altitude figure.
  for (let i = 0; i < c.fleetCount; i++) {
    const o = i * FLEET_STRIDE;
    const id = c.fleet[o + FLEET.id];
    const activity = activityOf(c, id);
    const condition=radioCondition(id,c.contact,c.radioNodes);
    const cell = condition ? radioDroneCell(droneState(activity),condition==='silent'?'silent':'degraded') : droneCell(droneState(activity));
    const alpha = focusAlpha(f, droneRelated(f, id)) * (condition==='silent'?.78:1);
    const caution=condition==='silent'||custodyDependsOn(id,c.contact);
    const flags=(condition==='silent'?1:condition==='deaf'?2:condition==='jammed'?3:0)+(caution?4:0);
    const heardStation=c.radioNodes.find((n)=>n.id===id)?.heard_station;
    const age=condition==='deaf'?(c.tick-(heardStation??0))/10:fleetAge(id,c.fleet);
    w.put(c.fleet[o + FLEET.e], c.fleet[o + FLEET.u], -c.fleet[o + FLEET.n], cell, s.friendly, alpha, MARK.drone, id, flags, activity, c.fleetAgl[i],age);
    if(condition) w.put(c.fleet[o+FLEET.e],c.fleet[o+FLEET.u],-c.fleet[o+FLEET.n],cellOf(condition==='silent'?'radio-silent':'radio-degraded'),caution?s.attention:s.control,alpha,0);
  }

  // The selected symbol once more, over any neighbour, and its ring, last so they sit on top.
  const at = s.at;
  const row = selection ? anchorOf(c, selection, at) : -1;
  if (selection?.kind === 'drone' && row >= 0) {
    const condition = radioCondition(selection.id, c.contact, c.radioNodes);
    const alpha = condition === 'silent' ? .78 : 1;
    const cell = condition ? radioDroneCell(droneState(activityOf(c, selection.id)), condition === 'silent' ? 'silent' : 'degraded') : droneCellOf(c, selection.id);
    w.put(at.x, at.y, at.z, cell, s.friendly, alpha, 0);
    if (condition) w.put(at.x, at.y, at.z, cellOf(condition === 'silent' ? 'radio-silent' : 'radio-degraded'), condition === 'silent' || custodyDependsOn(selection.id, c.contact) ? s.attention : s.control, alpha, 0);
    w.put(at.x, at.y, at.z, CELL.selection, s.selection, 1, 0);
  } else if (selection?.kind === 'track' && row >= 0) {
    trackColorInto(s.trackColor, c.tracks[row * TRACK_STRIDE + TRACK.age]);
    w.put(at.x, at.y, at.z, trackCellAt(c, row, s.held[row] === 1), s.trackColor, 1, 0);
    w.put(at.x, at.y, at.z, CELL.selection, s.selection, 1, 0);
  }
  // A list row's hover (R8): the entity's ring in the focus ring's neutral, never the selection's white, and none over
  // the selection's own ring.
  const hovered = hover !== null && !(selection && sameSelection(hover, selection)) && anchorOf(c, hover, at) >= 0;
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
  const station = useMemo((): Anchor => {
    const { e, n } = session.scenario.ground_station;
    const { header, heights } = session.terrain;
    return { x: e, y: heightAt(header, heights, e, n) + LIFT_M, z: -n };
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
    const { hover, named } = useStore.getState();
    // The pulse's phase on the display frame's clock (`frameCache.at`), as `keepRendering` reads it; none drawn under
    // reduced motion (design §4.12), where the named drones' labels alone show.
    const truth=useRadio.getState().truth;
    const jammers=frameCache.lens==='truth'&&truth&&truth.tick<=frameCache.tick?truth.jammers:[];
    writeSymbols(res.writer, frameCache, res.scratch, station, focus, hover, named?.drones ?? NONE, pulsePhase(named, frameCache.at, reducedMotion()),jammers);
    res.geometry.instanceCount = res.writer.finish();
    res.material.uniforms.uResolution.value.set(width, height);
  });

  return <primitive object={res.mesh} />;
}
