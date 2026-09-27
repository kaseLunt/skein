import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { downsampleFactor } from './coords';
import { coverageFreshness, terrainMaterial } from './terrainMaterial';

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

/**
 * The terrain, and under the View-as lens the viewed drone's coverage grid washed over it (spec
 * §7.3): one byte of freshness per search cell of the grid the engine resolved (`session.search`),
 * rewritten when a drone query lands (2 Hz), never per frame. The wash is the one lens-specific
 * part of the terrain; it reads the drone query and nothing else.
 */
export function Terrain({ session }: { session: SessionInfo }) {
  const geometry = useMemo(() => buildTerrainGeometry(session), [session]);
  const material = useMemo(() => terrainMaterial(), []);
  const lens = useStore((s) => s.lens);
  const result = useStore((s) => s.viewResult);
  const coverage = useMemo(() => {
    const { cols, rows } = session.search;
    const data = new Uint8Array(cols * rows);
    const texture = new THREE.DataTexture(data, cols, rows, THREE.RedFormat, THREE.UnsignedByteType);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    // Rows of `cols` bytes, not padded to four.
    texture.unpackAlignment = 1;
    texture.needsUpdate = true;
    return { texture, data };
  }, [session]);
  useEffect(() => () => coverage.texture.dispose(), [coverage]);

  useEffect(() => {
    const u = material.uniforms;
    const { cols, rows, cell_m } = session.search;
    u.uCoverage.value = coverage.texture;
    (u.uGrid.value as THREE.Vector2).set(cols, rows);
    u.uCellM.value = cell_m;
    const ages = lens === 'view' ? result?.coverage : undefined;
    const on = ages !== undefined && ages.length === coverage.data.length;
    if (on) {
      for (let i = 0; i < ages.length; i++) coverage.data[i] = Math.round(255 * coverageFreshness(ages[i]));
      coverage.texture.needsUpdate = true;
    }
    u.uCoverageOn.value = on ? 1 : 0;
  }, [lens, result, coverage, material, session]);

  return <mesh geometry={geometry} material={material} />;
}
