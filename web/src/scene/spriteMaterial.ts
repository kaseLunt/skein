import * as THREE from 'three';
import { COLORS, HALO_ALPHA } from './palette';
import { ATLAS_COLS } from './symbolAtlas';

/**
 * Screen-space symbols (spec §9 rule 2): each instance is a quad centred on a world anchor and a
 * fixed number of CSS pixels across, whatever the camera, drawn over everything. Per instance:
 * `anchor` (world), `cell` (atlas cell), `tint`, `size` (CSS px) and `alpha` (dimming).
 */
export function spriteMaterial(atlas: THREE.Texture, rows: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uAtlas: { value: atlas },
      uGrid: { value: new THREE.Vector2(ATLAS_COLS, rows) },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uHalo: { value: new THREE.Color(COLORS.background) },
      uHaloAlpha: { value: HALO_ALPHA },
      uAttention: { value: new THREE.Color(COLORS.attention) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 anchor;
      attribute float cell;
      attribute vec3 tint;
      attribute float size;
      attribute float alpha;
      uniform vec2 uGrid;
      uniform vec2 uResolution;
      varying vec2 vUv;
      varying vec3 vTint;
      varying float vAlpha;
      void main() {
        vec4 clip = projectionMatrix * viewMatrix * vec4(anchor, 1.0);
        clip.xy += position.xy * size * 2.0 / uResolution * clip.w;
        gl_Position = clip;
        vec2 at = vec2(mod(cell, uGrid.x), floor(cell / uGrid.x));
        vUv = (at + vec2(position.x + 0.5, 0.5 - position.y)) / uGrid;
        vTint = tint;
        vAlpha = alpha;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtlas;
      uniform vec3 uHalo;
      uniform float uHaloAlpha;
      uniform vec3 uAttention;
      varying vec2 vUv;
      varying vec3 vTint;
      varying float vAlpha;
      void main() {
        vec3 m = texture2D(uAtlas, vUv).rgb;
        vec3 rgb = mix(mix(uHalo, vTint, m.r), uAttention, m.b);
        float a = max(max(m.r, m.b), uHaloAlpha * m.g) * vAlpha;
        if (a < 0.01) discard;
        gl_FragColor = vec4(rgb, a);
        #include <colorspace_fragment>
      }`,
  });
}
