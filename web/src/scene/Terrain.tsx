import { useMemo } from 'react';
import * as THREE from 'three';
import type { SessionInfo } from '../transport/types';
import { downsampleFactor } from './coords';
import { terrainMaterial } from './terrainMaterial';

export function buildTerrainGeometry(session: SessionInfo): THREE.BufferGeometry {
  const { header, heights } = session.terrain;
  const step = downsampleFactor(header.cols, header.rows);
  const cols = Math.floor((header.cols - 1) / step) + 1;
  const rows = Math.floor((header.rows - 1) / step) + 1;
  const positions = new Float32Array(cols * rows * 3);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const sc = Math.min(c * step, header.cols - 1);
      const sr = Math.min(r * step, header.rows - 1);
      const i = (r * cols + c) * 3;
      positions[i] = sc * header.cell_m;
      positions[i + 1] = header.height_offset_m + heights[sr * header.cols + sc] * header.height_scale_m;
      positions[i + 2] = -sr * header.cell_m;
    }
  }
  const index = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let k = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      // Counter-clockwise seen from above, so faces point up (+Y).
      index.set([a, b, d, b, e, d], k);
      k += 6;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export function Terrain({ session }: { session: SessionInfo }) {
  const geometry = useMemo(() => buildTerrainGeometry(session), [session]);
  const material = useMemo(() => terrainMaterial(), []);
  return <mesh geometry={geometry} material={material} />;
}
