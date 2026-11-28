import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { view } from './CameraRig';
import { RING_BUILD, RING_RENDER_ORDER, contextNormals, ringGeometry, ringSquare } from './contextRing';
import { sceneStats } from './sceneStats';
import { contextMaterial } from './terrainMaterial';

/**
 * The context ring (design §4.4 TR6, F13), once loaded: one mesh, lit per pixel from its own normals, fading out in 3D.
 * Built and uploaded once; it draws before the roads and the exercise boundary (`RING_RENDER_ORDER`), while the Layers
 * panel's toggle is on (`layers.context`, C13), read in the frame loop.
 */
export function ContextTerrain({ session }: { session: SessionInfo }) {
  const ctx = useStore((s) => s.context);
  const built = useMemo(() => {
    if (!ctx) return null;
    const start = performance.now();
    const { header, heights } = session.terrain;
    const normals = new THREE.DataTexture(contextNormals(ctx), ctx.header.cols, ctx.header.rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    [normals.magFilter, normals.minFilter, normals.needsUpdate] = [THREE.LinearFilter, THREE.LinearFilter, true];
    const out = { geometry: ringGeometry(header, heights, ctx), normals, material: contextMaterial(normals, ringSquare(header), ctx.header) };
    // The build's time on the main thread, for the §8.2 probe to set beside time to interactive (Task 8 review M1).
    performance.measure(RING_BUILD, { start });
    return out;
  }, [ctx, session]);
  useEffect(() => () => [built?.geometry, built?.normals, built?.material].forEach((x) => x?.dispose()), [built]);
  useFrame(() => {
    if (!built) return;
    const is3d = view.mode === '3d' ? 1 : 0;
    built.material.uniforms.uFade.value = is3d;
    built.material.uniforms.uMode3d.value = is3d;
    built.material.visible = useStore.getState().layers.context;
    sceneStats.contextShown = built.material.visible ? 1 : 0;
  });
  return built ? <mesh geometry={built.geometry} material={built.material} renderOrder={RING_RENDER_ORDER} /> : null;
}
