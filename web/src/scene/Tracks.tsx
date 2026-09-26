import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import { TRACK, TRACK_STRIDE, alphaAt, interpolateTracksInto } from '../transport/frame';
import { headingToYaw } from './coords';
import { type Ellipse, ellipseInto } from './ellipse';
import { trackColorInto } from './palette';

/** Most operator tracks drawn: one per vehicle plus short-lived duplicates. */
export const MAX_TRACKS = 256;
/** Track overlays, and the custody links that end on them, float this far above the terrain under the track, m. */
export const LIFT_M = 6;
/** The velocity leader reaches where the track will be this many seconds ahead. */
const LEADER_S = 10;
const LEADER_WIDTH_M = 6;
/** Fixed-size centre marker, m: a tight ellipse is smaller than a pixel at the default camera distance. */
const MARKER_M = 22;
/** Smallest drawn scale, m, so a degenerate axis never collapses a matrix. */
const MIN_SCALE_M = 0.1;

function overlay(opacity: number): THREE.MeshBasicMaterial {
  // Track symbols are information, not geometry: always drawn over the terrain.
  return new THREE.MeshBasicMaterial({ transparent: true, opacity, depthTest: false, depthWrite: false });
}

function finish(mesh: THREE.InstancedMesh, count: number): void {
  mesh.count = count;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/**
 * The operator picture (spec §7.2): each ground-station track as its 2σ position ellipse, a
 * centre marker and a velocity leader, coloured by the staleness ramp.
 */
export function Tracks() {
  const fill = useRef<THREE.InstancedMesh>(null);
  const ring = useRef<THREE.InstancedMesh>(null);
  const marker = useRef<THREE.InstancedMesh>(null);
  const leader = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => {
    const disc = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
    const band = new THREE.RingGeometry(0.88, 1, 48).rotateX(-Math.PI / 2);
    const dot = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
    // A unit bar from the origin along −Z, the direction models face.
    const bar = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, -0.5);
    return { disc, band, dot, bar };
  }, []);
  const material = useMemo(
    () => ({ fill: overlay(0.16), ring: overlay(0.9), marker: overlay(0.95), leader: overlay(0.85) }),
    [],
  );
  // Preallocated so the frame loop never allocates.
  const scratch = useMemo(
    () => ({
      buf: new Float32Array(MAX_TRACKS * TRACK_STRIDE),
      obj: new THREE.Object3D(),
      color: new THREE.Color(),
      ellipse: { major: 0, minor: 0, angle: 0 } as Ellipse,
    }),
    [],
  );

  useFrame(() => {
    const f = fill.current;
    const r = ring.current;
    const m = marker.current;
    const l = leader.current;
    const { prev, curr, prevAt, currAt } = useStore.getState();
    if (!f || !r || !m || !l || !prev || !curr) return;
    const { buf, obj, color, ellipse } = scratch;
    const n = interpolateTracksInto(buf, prev.tracks, curr.tracks, alphaAt(performance.now(), prevAt, currAt));
    for (let i = 0; i < n; i++) {
      const o = i * TRACK_STRIDE;
      trackColorInto(color, buf[o + TRACK.age]);
      ellipseInto(ellipse, buf[o + TRACK.cee], buf[o + TRACK.cen], buf[o + TRACK.cnn]);
      obj.position.set(buf[o + TRACK.e], buf[o + TRACK.u] + LIFT_M, -buf[o + TRACK.n]);

      obj.rotation.set(0, ellipse.angle, 0);
      obj.scale.set(Math.max(ellipse.major, MIN_SCALE_M), 1, Math.max(ellipse.minor, MIN_SCALE_M));
      obj.updateMatrix();
      f.setMatrixAt(i, obj.matrix);
      f.setColorAt(i, color);
      r.setMatrixAt(i, obj.matrix);
      r.setColorAt(i, color);

      obj.rotation.set(0, 0, 0);
      obj.scale.set(MARKER_M, 1, MARKER_M);
      obj.updateMatrix();
      m.setMatrixAt(i, obj.matrix);
      m.setColorAt(i, color);

      const ve = buf[o + TRACK.ve];
      const vn = buf[o + TRACK.vn];
      obj.rotation.set(0, headingToYaw(Math.atan2(ve, vn)), 0);
      obj.scale.set(LEADER_WIDTH_M, 1, Math.max(Math.hypot(ve, vn) * LEADER_S, MIN_SCALE_M));
      obj.updateMatrix();
      l.setMatrixAt(i, obj.matrix);
      l.setColorAt(i, color);
    }
    finish(f, n);
    finish(r, n);
    finish(m, n);
    finish(l, n);
  });

  return (
    <>
      <instancedMesh ref={fill} args={[geometry.disc, material.fill, MAX_TRACKS]} frustumCulled={false} renderOrder={10} />
      <instancedMesh ref={ring} args={[geometry.band, material.ring, MAX_TRACKS]} frustumCulled={false} renderOrder={11} />
      <instancedMesh ref={leader} args={[geometry.bar, material.leader, MAX_TRACKS]} frustumCulled={false} renderOrder={12} />
      <instancedMesh ref={marker} args={[geometry.dot, material.marker, MAX_TRACKS]} frustumCulled={false} renderOrder={13} />
    </>
  );
}
