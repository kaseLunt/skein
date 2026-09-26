import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import { DRONE, DRONE_STRIDE, FLEET, FLEET_STRIDE, LINK, LINK_STRIDE, TRACK, TRACK_STRIDE } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { view } from './CameraRig';
import { heightAt } from './coords';
import { type FrameCache, MAX_TRACKS, findFleet, frameCache } from './frameCache';
import { findTrack } from './linkSegments';
import { MARK, MAX_MARKS, marks } from './marks';
import { COLORS, FRESH_S, trackColorInto } from './palette';
import { spriteMaterial } from './spriteMaterial';
import { ATLAS_COLS, buildSymbolAtlas } from './symbolAtlas';
import { SYMBOLS, cellOf, droneCell, droneState, trackCell } from './symbolGeometry';
import { SymbolWriter } from './symbolWriter';
import { LIFT_M } from './Tracks';

/** Symbols draw after every line layer, over everything. */
export const SYMBOL_RENDER_ORDER = 20;
/** Most symbol instances drawn per frame. */
const CAPACITY = MAX_MARKS;
/** A drone's foot is drawn only when its stalk is at least this long on screen, px. */
const FOOT_MIN_STALK_PX = 12;
/** The foot marks the ground under a drone, quieter than the drone itself. */
const FOOT_ALPHA = 0.8;
/** The fixed symbols' atlas cells, looked up once. */
const CELL = { station: cellOf('ground-station'), foot: cellOf('foot'), selection: cellOf('selection') };

/** The atlas cell for drone `id`'s activity in the display frame (drones are listed in id order from 1). */
function droneCellOf(c: FrameCache, id: number): number {
  const d = id - 1;
  return droneCell(droneState(d >= 0 && d < c.droneCount ? c.drones[d * DRONE_STRIDE + DRONE.activity] : 0));
}

/** The atlas cell for track `i` of the display frame, `held` when a custody link reaches it. */
function trackCellAt(c: FrameCache, i: number, held: boolean): number {
  const o = i * TRACK_STRIDE;
  return trackCell(held, c.tracks[o + TRACK.age] > FRESH_S, c.tracks[o + TRACK.high] === 1);
}

/**
 * Every symbol in one draw call (spec §7.2, §9 rule 2): the ground station, each drone's foot on
 * the ground, the operator picture's tracks, the fleet as the ground station sees it and the
 * selection ring, in that order, so later ones draw on top. Each is a constant-size screen-space
 * sprite with a dark halo. Where each lands on screen is published in `marks` for picking and
 * labels. Reads the display frame (`frameCache`) and projects through the camera the rig draws
 * with (`view.camera`).
 */
export function Symbols({ session }: { session: SessionInfo }) {
  const res = useMemo(() => {
    const atlas = buildSymbolAtlas();
    const material = spriteMaterial(atlas, Math.ceil(SYMBOLS.length / ATLAS_COLS));
    const writer = new SymbolWriter(CAPACITY, marks);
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
    return {
      atlas,
      material,
      geometry,
      mesh,
      writer,
      held: new Uint8Array(MAX_TRACKS),
      friendly: new THREE.Color(COLORS.friendly),
      selection: new THREE.Color(COLORS.selection),
      trackColor: new THREE.Color(),
    };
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
  const station = useMemo(() => {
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
    const c = frameCache;
    const w = res.writer;
    const { width, height } = state.size;
    const { selection } = useStore.getState();
    w.begin(camera, width, height);
    w.put(station.x, station.y, station.z, CELL.station, res.friendly, 1, MARK.station);

    // A foot marks the ground under a drone only where its stalk shows: looking straight down, the
    // foot would sit inside the drone's frame and read as the idle marker.
    for (let i = 0; i < c.fleetCount; i++) {
      const o = i * FLEET_STRIDE;
      const e = c.fleet[o + FLEET.e];
      const n = c.fleet[o + FLEET.n];
      const ground = c.fleetGround[i];
      if (w.screenDistance(e, c.fleet[o + FLEET.u], -n, e, ground, -n) >= FOOT_MIN_STALK_PX) {
        w.put(e, ground, -n, CELL.foot, res.friendly, FOOT_ALPHA, 0);
      }
    }

    // Tracks: held when a custody link reaches them (spec §7.2).
    res.held.fill(0, 0, c.trackCount);
    for (let i = 0; i + LINK_STRIDE <= c.links.length; i += LINK_STRIDE) {
      const t = findTrack(c.tracks, c.trackCount, c.links[i + LINK.origin], c.links[i + LINK.seq]);
      if (t >= 0) res.held[t] = 1;
    }
    for (let i = 0; i < c.trackCount; i++) {
      const o = i * TRACK_STRIDE;
      trackColorInto(res.trackColor, c.tracks[o + TRACK.age]);
      const e = c.tracks[o + TRACK.e];
      const n = c.tracks[o + TRACK.n];
      const u = c.tracks[o + TRACK.u] + LIFT_M;
      w.put(e, u, -n, trackCellAt(c, i, res.held[i] === 1), res.trackColor, 1, MARK.track, c.tracks[o + TRACK.origin], c.tracks[o + TRACK.seq]);
    }

    // The fleet where the ground station sees it; the state from each drone's activity.
    for (let i = 0; i < c.fleetCount; i++) {
      const o = i * FLEET_STRIDE;
      const id = c.fleet[o + FLEET.id];
      w.put(c.fleet[o + FLEET.e], c.fleet[o + FLEET.u], -c.fleet[o + FLEET.n], droneCellOf(c, id), res.friendly, 1, MARK.drone, id);
    }

    // The selected symbol once more, over any neighbour, and its ring, last so they sit on top.
    if (selection?.kind === 'drone') {
      const f = findFleet(c.fleet, c.fleetCount, selection.id);
      if (f >= 0) {
        const o = f * FLEET_STRIDE;
        const e = c.fleet[o + FLEET.e];
        const n = c.fleet[o + FLEET.n];
        const u = c.fleet[o + FLEET.u];
        w.put(e, u, -n, droneCellOf(c, selection.id), res.friendly, 1, 0);
        w.put(e, u, -n, CELL.selection, res.selection, 1, 0);
      }
    } else if (selection?.kind === 'track') {
      const t = findTrack(c.tracks, c.trackCount, selection.origin, selection.seq);
      if (t >= 0) {
        const o = t * TRACK_STRIDE;
        const e = c.tracks[o + TRACK.e];
        const n = c.tracks[o + TRACK.n];
        const u = c.tracks[o + TRACK.u] + LIFT_M;
        trackColorInto(res.trackColor, c.tracks[o + TRACK.age]);
        w.put(e, u, -n, trackCellAt(c, t, res.held[t] === 1), res.trackColor, 1, 0);
        w.put(e, u, -n, CELL.selection, res.selection, 1, 0);
      }
    }

    res.geometry.instanceCount = w.finish();
    res.material.uniforms.uResolution.value.set(width, height);
  });

  return <primitive object={res.mesh} />;
}
