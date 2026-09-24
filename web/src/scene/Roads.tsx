import { useMemo } from 'react';
import * as THREE from 'three';
import type { SessionInfo } from '../transport/types';
import { heightAt } from './coords';

const LIFT_M = 3;

export function Roads({ session }: { session: SessionInfo }) {
  const geometry = useMemo(() => {
    const { header, heights } = session.terrain;
    const pts: number[] = [];
    for (const edge of session.roads.edges) {
      for (let i = 0; i + 1 < edge.points.length; i++) {
        const [e0, n0] = edge.points[i];
        const [e1, n1] = edge.points[i + 1];
        pts.push(e0, heightAt(header, heights, e0, n0) + LIFT_M, -n0);
        pts.push(e1, heightAt(header, heights, e1, n1) + LIFT_M, -n1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [session]);
  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial color="#b9a878" transparent opacity={0.55} />
    </lineSegments>
  );
}
