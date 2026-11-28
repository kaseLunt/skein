import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { shownBasemap, useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { view } from './CameraRig';
import { downsampleFactor, meshPosts } from './coords';
import { frameCache } from './frameCache';
import { CONTOUR_ALPHA } from './palette';
import { sceneStats } from './sceneStats';
import { coverageFreshness, terrainMaterial } from './terrainMaterial';

/**
 * The tile as one mesh through `meshPosts`: every `step`-th sample (`downsampleFactor`), and always the last row and column,
 * so the mesh reaches the tile's edges, where the context ring's seam and cut-out begin: Valley of Fire's 1,024 samples draw
 * 0, 20, …, 10,220 m and then 10,230 m (pre-flight H5).
 */
export function buildTerrainGeometry(session: SessionInfo): THREE.BufferGeometry {
  const { header, heights } = session.terrain;
  const step = downsampleFactor(header.cols, header.rows);
  const [pc, pr] = [meshPosts(header.cols, step), meshPosts(header.rows, step)];
  const [cols, rows] = [pc.length, pr.length];
  const positions = new Float32Array(cols * rows * 3);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [sc, sr] = [pc[c], pr[r]];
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
 * The terrain, and the coverage grid the display frame holds washed over it: under the View-as lens
 * the viewed drone's own (spec §7.3), put there by `displayFrame` with the rest of its knowledge,
 * so the wash follows the same rules as every other layer (nothing after a seek until the drone is
 * asked again). One byte of freshness per search cell of the grid the engine resolved
 * (`session.search`), rewritten only when a new grid arrives (2 Hz), never per frame. The contours show while the Layers
 * panel's toggle is on (`layers.contours`, C13), read in the frame loop: the toggle draws the frame that shows it. The
 * Imagery drape (design §4.4 F14) is the store's (`setBasemap` loads it, `setSession` disposes a replaced one): the shader
 * draws it once the basemap asks for it and its textures are here, never before (`shownBasemap`), and nothing here writes
 * the store or disposes them.
 */
export function Terrain({ session }: { session: SessionInfo }) {
  const geometry = useMemo(() => buildTerrainGeometry(session), [session]);
  const material = useMemo(() => terrainMaterial(), []);
  const basemap = useStore((s) => s.basemap);
  const imagery = useStore((s) => s.imagery);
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
  /** The coverage grid the texture holds now, so it is rewritten only for a new one. */
  const shown = useRef<Uint16Array | null>(null);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const u = material.uniforms;
    const { cols, rows, cell_m } = session.search;
    u.uCoverage.value = coverage.texture;
    (u.uGrid.value as THREE.Vector2).set(cols, rows);
    u.uCellM.value = cell_m;
    u.uCoverageOn.value = 0;
    shown.current = null;
    invalidate();
    return () => coverage.texture.dispose();
  }, [coverage, material, session, invalidate]);
  useEffect(() => {
    const u = material.uniforms;
    // The drape's four tiles in `QUADS` order, or none: a drape replaced by a new session is disposed, and never sampled.
    u.uImagery.value = imagery?.textures ?? [null, null, null, null];
    if (imagery !== null) {
      const { tone, origin_e, origin_n, size_m } = imagery.header;
      (u.uTone.value as THREE.Vector3).set(tone.lo, tone.hi, tone.gamma);
      (u.uImageryOrigin.value as THREE.Vector2).set(origin_e, origin_n);
      u.uImageryHalf.value = size_m / 2;
    }
    u.uImageryOn.value = shownBasemap({ basemap, imagery }) === 'imagery' ? 1 : 0;
    invalidate();
  }, [basemap, imagery, material, invalidate]);

  useFrame(() => {
    material.uniforms.uMode3d.value = view.mode === '3d' ? 1 : 0;
    material.uniforms.uContourAlpha.value = useStore.getState().layers.contours ? CONTOUR_ALPHA : 0;
    sceneStats.contourAlpha = material.uniforms.uContourAlpha.value;
    sceneStats.imageryOn = material.uniforms.uImageryOn.value;
    const ages = frameCache.coverage;
    if (ages === shown.current) return;
    shown.current = ages;
    const on = ages !== null && ages.length === coverage.data.length;
    if (on) {
      for (let i = 0; i < ages.length; i++) coverage.data[i] = Math.round(255 * coverageFreshness(ages[i]));
      coverage.texture.needsUpdate = true;
    }
    material.uniforms.uCoverageOn.value = on ? 1 : 0;
  });

  return <mesh geometry={geometry} material={material} />;
}
