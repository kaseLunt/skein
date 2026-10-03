import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { TRACK, TRACK_STRIDE } from '../transport/frame';
import { type Ellipse, ellipseInto } from './ellipse';
import { focus, focusAlpha, trackRelated } from './focus';
import { MAX_TRACKS, frameCache } from './frameCache';
import { LINE_PX } from './lineWidths';
import { MASK_INK, TRACK_FILL_ALPHA, dimInto, trackColorInto } from './palette';
import { type WideLineStyle, disposeWideLines, showWideLines, uploadWideLines, wideLines } from './wideLines';

/** Track overlays, and the custody links that end on them, float this far above the terrain under the track, m. */
export const LIFT_M = 6;
/** The velocity leader reaches where the track will be this many seconds ahead (the Layers panel's row names it). */
export const LEADER_S = 10;
/** Segments per uncertainty ellipse. */
const ELLIPSE_SEGMENTS = 32;
/** Smallest drawn scale, m, so a degenerate axis never collapses a matrix. */
const MIN_SCALE_M = 0.1;

/** cos and sin around the unit circle, computed once. */
const COS = new Float64Array(ELLIPSE_SEGMENTS + 1);
const SIN = new Float64Array(ELLIPSE_SEGMENTS + 1);
for (let k = 0; k <= ELLIPSE_SEGMENTS; k++) {
  COS[k] = Math.cos((2 * Math.PI * k) / ELLIPSE_SEGMENTS);
  SIN[k] = Math.sin((2 * Math.PI * k) / ELLIPSE_SEGMENTS);
}

/**
 * Both line layers take each track's age ink per vertex, drawn as written (`MASK_INK`). The
 * outline is joined from short pieces, so it draws at opacity 1: LineMaterial's round caps overlap
 * at every joint, and a translucent outline would blend there twice and bead. A leader is one
 * segment and may stay translucent.
 */
export const TRACK_STYLES: { outline: WideLineStyle; leader: WideLineStyle } = {
  outline: { color: MASK_INK, widthPx: LINE_PX.ellipse, opacity: 1, renderOrder: 11, depthTest: false, vertexColors: true },
  leader: { color: MASK_INK, widthPx: LINE_PX.velocity, opacity: 0.85, renderOrder: 12, depthTest: false, vertexColors: true },
};

/**
 * The display frame's track geometry (spec §7.2): each ground-station track's 2σ position ellipse
 * (under View as, each of the viewed drone's own tracks'), outlined at 1.5 px over a faint fill,
 * and its 10 s velocity leader, coloured by the track's age in its two inks (`trackColorInto`,
 * OD22). With a selection, the tracks it does not relate to take their colour at `DIM` over the
 * lit terrain, as their symbols are dimmed (spec §9 rule 6). The track's symbol itself is drawn by
 * `Symbols`. Reads the display frame (`frameCache`).
 */
export function Tracks() {
  const fill = useRef<THREE.InstancedMesh>(null);
  const res = useMemo(
    () => ({
      outline: wideLines(MAX_TRACKS * ELLIPSE_SEGMENTS, TRACK_STYLES.outline),
      leader: wideLines(MAX_TRACKS, TRACK_STYLES.leader),
      disc: new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2),
      fillMaterial: new THREE.MeshBasicMaterial({ transparent: true, opacity: TRACK_FILL_ALPHA, depthTest: false, depthWrite: false }),
      obj: new THREE.Object3D(),
      color: new THREE.Color(),
      ellipse: { major: 0, minor: 0, angle: 0 } as Ellipse,
    }),
    [],
  );
  useEffect(
    () => () => {
      disposeWideLines(res.outline);
      disposeWideLines(res.leader);
      res.disc.dispose();
      res.fillMaterial.dispose();
    },
    [res],
  );

  useFrame((state) => {
    const f = fill.current;
    if (!f) return;
    const c = frameCache;
    const { obj, color, ellipse } = res;
    const pos = res.outline.positions;
    const col = res.outline.colors!;
    const lpos = res.leader.positions;
    const lcol = res.leader.colors!;
    let s = 0;
    for (let i = 0; i < c.trackCount; i++) {
      const o = i * TRACK_STRIDE;
      const e = c.tracks[o + TRACK.e];
      const n = c.tracks[o + TRACK.n];
      const u = c.tracks[o + TRACK.u] + LIFT_M;
      trackColorInto(color, c.tracks[o + TRACK.age]);
      dimInto(color, focusAlpha(focus, trackRelated(focus, c.tracks[o + TRACK.origin], c.tracks[o + TRACK.seq])));
      ellipseInto(ellipse, c.tracks[o + TRACK.cee], c.tracks[o + TRACK.cen], c.tracks[o + TRACK.cnn]);
      const ca = Math.cos(ellipse.angle);
      const sa = Math.sin(ellipse.angle);
      for (let k = 0; k < ELLIPSE_SEGMENTS; k++) {
        for (let end = 0; end < 2; end++) {
          const cx = COS[k + end];
          const sx = SIN[k + end];
          const de = ellipse.major * cx * ca - ellipse.minor * sx * sa;
          const dn = ellipse.major * cx * sa + ellipse.minor * sx * ca;
          const p = s * 6 + end * 3;
          pos[p] = e + de;
          pos[p + 1] = u;
          pos[p + 2] = -(n + dn);
          col[p] = color.r;
          col[p + 1] = color.g;
          col[p + 2] = color.b;
        }
        s++;
      }
      const l = i * 6;
      lpos[l] = e;
      lpos[l + 1] = u;
      lpos[l + 2] = -n;
      lpos[l + 3] = e + c.tracks[o + TRACK.ve] * LEADER_S;
      lpos[l + 4] = u;
      lpos[l + 5] = -(n + c.tracks[o + TRACK.vn] * LEADER_S);
      for (let end = 0; end < 6; end += 3) {
        lcol[l + end] = color.r;
        lcol[l + end + 1] = color.g;
        lcol[l + end + 2] = color.b;
      }

      obj.position.set(e, u, -n);
      obj.rotation.set(0, ellipse.angle, 0);
      obj.scale.set(Math.max(ellipse.major, MIN_SCALE_M), 1, Math.max(ellipse.minor, MIN_SCALE_M));
      obj.updateMatrix();
      f.setMatrixAt(i, obj.matrix);
      f.setColorAt(i, color);
    }
    // The tracks move every frame, so the segments drawn are uploaded every frame.
    uploadWideLines(res.outline, s);
    uploadWideLines(res.leader, c.trackCount);
    const { width, height } = state.size;
    showWideLines(res.outline, s, width, height);
    showWideLines(res.leader, c.trackCount, width, height);
    f.count = c.trackCount;
    f.instanceMatrix.needsUpdate = true;
    if (f.instanceColor) f.instanceColor.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh ref={fill} args={[res.disc, res.fillMaterial, MAX_TRACKS]} frustumCulled={false} renderOrder={10} />
      <primitive object={res.outline.line} />
      <primitive object={res.leader.line} />
    </>
  );
}
