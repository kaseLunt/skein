import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import { HEADING_OFFSET, VEHICLE_STRIDE, alphaAt, interpolateInto } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { headingToYaw } from './coords';
import { COLORS } from './palette';

const LIFT_M = 5;

export function Vehicles({ session }: { session: SessionInfo }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const count = session.vehicles;
  const geometry = useMemo(() => new THREE.BoxGeometry(14, 8, 26), []);
  const scratch = useMemo(() => ({ buf: new Float32Array(count * VEHICLE_STRIDE), obj: new THREE.Object3D() }), [count]);

  useFrame(() => {
    const m = mesh.current;
    const { prev, curr, prevAt, currAt } = useStore.getState();
    if (!m || !prev || !curr) return;
    interpolateInto(scratch.buf, prev.vehicles, curr.vehicles, VEHICLE_STRIDE, HEADING_OFFSET, alphaAt(performance.now(), prevAt, currAt));
    const n = Math.min(count, Math.floor(curr.vehicles.length / VEHICLE_STRIDE));
    for (let i = 0; i < n; i++) {
      const o = i * VEHICLE_STRIDE;
      scratch.obj.position.set(scratch.buf[o], scratch.buf[o + 2] + LIFT_M, -scratch.buf[o + 1]);
      scratch.obj.rotation.set(0, headingToYaw(scratch.buf[o + 3]), 0);
      scratch.obj.updateMatrix();
      m.setMatrixAt(i, scratch.obj.matrix);
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, count]} frustumCulled={false}>
      {/* Truth: the evaluator's view, neutral so the operator picture's tracks carry the colour. */}
      <meshBasicMaterial color={COLORS.truth} />
    </instancedMesh>
  );
}
