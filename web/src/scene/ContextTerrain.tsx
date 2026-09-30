import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { view } from './CameraRig';
import { RING_RENDER_ORDER, contextNormals, ringGeometry, ringSquare } from './contextRing';
import { contextMaterial } from './terrainMaterial';

/**
 * The context ring (design §4.4 TR6, F13), once loaded: one mesh, lit per pixel from its own normals, fading out in 3D.
 * Built and uploaded once; it draws before the roads and the exercise boundary (`RING_RENDER_ORDER`).
 */
export function ContextTerrain({ session }: { session: SessionInfo }) {
  const ctx = useStore((s) => s.context);
  const built = useMemo(() => {
    if (!ctx) return null;
    const { header, heights } = session.terrain;
    const normals = new THREE.DataTexture(contextNormals(ctx), ctx.header.cols, ctx.header.rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    [normals.magFilter, normals.minFilter, normals.needsUpdate] = [THREE.LinearFilter, THREE.LinearFilter, true];
    return { geometry: ringGeometry(header, heights, ctx), normals, material: contextMaterial(normals, ringSquare(header), ctx.header) };
  }, [ctx, session]);
  useEffect(() => () => [built?.geometry, built?.normals, built?.material].forEach((x) => x?.dispose()), [built]);
  useFrame(() => {
    if (built) built.material.uniforms.uFade.value = view.mode === '3d' ? 1 : 0;
  });
  return built ? <mesh geometry={built.geometry} material={built.material} renderOrder={RING_RENDER_ORDER} /> : null;
}
