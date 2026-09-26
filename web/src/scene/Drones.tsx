import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import { DRONE_STRIDE, HEADING_OFFSET, alphaAt, interpolateInto } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { headingToYaw } from './coords';
import { COLORS } from './palette';

export function Drones({ session }: { session: SessionInfo }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const count = session.drones;
  const geometry = useMemo(() => {
    const g = new THREE.ConeGeometry(12, 36, 12);
    g.rotateX(-Math.PI / 2); // tip toward −Z
    return g;
  }, []);
  // Preallocated so the frame loop never allocates.
  const scratch = useMemo(() => ({ buf: new Float32Array(count * DRONE_STRIDE), obj: new THREE.Object3D() }), [count]);

  useFrame(() => {
    const m = mesh.current;
    const { prev, curr, prevAt, currAt } = useStore.getState();
    if (!m || !prev || !curr) return;
    interpolateInto(scratch.buf, prev.drones, curr.drones, DRONE_STRIDE, HEADING_OFFSET, alphaAt(performance.now(), prevAt, currAt));
    const n = Math.min(count, Math.floor(curr.drones.length / DRONE_STRIDE));
    for (let i = 0; i < n; i++) {
      const o = i * DRONE_STRIDE;
      scratch.obj.position.set(scratch.buf[o], scratch.buf[o + 2], -scratch.buf[o + 1]);
      scratch.obj.rotation.set(0, headingToYaw(scratch.buf[o + 3]), 0);
      scratch.obj.updateMatrix();
      m.setMatrixAt(i, scratch.obj.matrix);
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, count]} frustumCulled={false}>
      <meshBasicMaterial color={COLORS.friendly} />
    </instancedMesh>
  );
}
