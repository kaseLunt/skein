import * as THREE from 'three';
import { RING_FADE_M } from './contextRing';
import { IMAGERY_GLSL } from './imagery';
import { LINE_PX } from './lineWidths';
import { COLORS, CONTEXT_LUMINANCE, CONTOUR_ALPHA } from './palette';
import { CELL_UV_GLSL } from './searchGrid';

/**
 * Under the View-as lens, a cell the drone knows was just observed is washed this far toward white
 * (mixed on linear channels): visible against the unwashed ground, with the roads still legible
 * over it (`readability.test.ts` holds both).
 */
export const COVERAGE_WASH = 0.025;
/**
 * A cell the viewed drone knows was observed within this many seconds is washed in full: the View-as wash's own (M1d F8),
 * apart from a track's age (`trackState.ts`'s `FRESH_S`).
 */
export const COVERAGE_FRESH_S = 5;
/** The wash fades out over this age, s: a cell last observed two minutes ago reads as unobserved. */
export const COVERAGE_FADE_S = 120;
/** The terrain's light, shared by the tile and the context ring, so both shade alike. */
const LIGHT = new THREE.Vector3(-0.5, 0.8, 0.35).normalize();

/** `px` as a GLSL float literal: a whole width keeps its point (`2.0`), so the shader compiles whatever the width. */
const glslFloat = (px: number) => (Number.isInteger(px) ? px.toFixed(1) : String(px));

/**
 * Dark tactical terrain: hillshade from the surface normal plus contour lines every `interval`
 * meters, each falling off over `LINE_PX.contour` px, the width the Layers panel's swatch draws
 * (design §4.11). Relief comes through light, not hue (spec §9 rule 1), and the lit side stays below
 * every symbol in luminance. Under the View-as lens (`uCoverageOn`), `uCoverage` (one byte of
 * freshness per search cell, `uGrid` cells of `uCellM` m, set from the engine's resolved grid)
 * washes each cell toward white by how recently the viewed drone knows it was observed: luminance
 * only, as a track's age is (OD22), so color keeps to meaning. With the Imagery basemap the shade is the drape's luma
 * through its tone (`IMAGERY_GLSL`), in the same range: relief through light, never hue.
 */
export function terrainMaterial(interval = 50): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLight: { value: LIGHT.clone() },
      uInterval: { value: interval },
      uBase: { value: new THREE.Color(COLORS.terrainBase) },
      uLit: { value: new THREE.Color(COLORS.terrainLit) },
      uContour: { value: new THREE.Color(COLORS.contour) },
      uContourAlpha: { value: CONTOUR_ALPHA },
      uCoverage: { value: null as THREE.Texture | null },
      uCoverageOn: { value: 0 },
      // Placeholders until `Terrain` sets the grid the engine resolved; unused while the wash is off.
      uGrid: { value: new THREE.Vector2(1, 1) },
      uCellM: { value: 1 },
      uWash: { value: new THREE.Color(COLORS.selection) },
      uWashAlpha: { value: COVERAGE_WASH },
      // The Imagery drape (`Terrain` sets them from the store's loaded drape); off, and unread, until it lands.
      uImagery: { value: [null, null, null, null] as (THREE.Texture | null)[] },
      uImageryOn: { value: 0 },
      uTone: { value: new THREE.Vector3(0, 255, 1) },
      uImageryOrigin: { value: new THREE.Vector2(0, 0) },
      uImageryHalf: { value: 1 },
      uMode3d: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying float vHeight;
      varying vec2 vGround;
      void main() {
        vNormal = normal;
        vHeight = position.y;
        vGround = vec2(position.x, -position.z);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      uniform float uInterval;
      uniform vec3 uBase;
      uniform vec3 uLit;
      uniform vec3 uContour;
      uniform float uContourAlpha;
      uniform sampler2D uCoverage;
      uniform float uCoverageOn;
      uniform vec2 uGrid;
      uniform float uCellM;
      uniform vec3 uWash;
      uniform float uWashAlpha;
      uniform float uMode3d;
      varying vec3 vNormal;
      varying float vHeight;
      varying vec2 vGround;
      ${CELL_UV_GLSL}
      ${IMAGERY_GLSL}
      void main() {
        vec3 n = uMode3d > 0.5 ? normalize(vec3(vNormal.x * 3.2, vNormal.y, vNormal.z * 3.2)) : normalize(vNormal);
        vec3 lightDir = uMode3d > 0.5 ? normalize(vec3(-0.72, 0.34, 0.60)) : uLight;
        float shade = uImageryOn > 0.5 ? imageryShade(vGround) : clamp(dot(n, lightDir), 0.0, 1.0);
        vec3 color = mix(uBase, uLit, shade);
        if (uCoverageOn > 0.5) {
          float fresh = texture2D(uCoverage, cellUv(vGround, uGrid, uCellM)).r;
          color = mix(color, uWash, uWashAlpha * fresh);
        }
        float f = vHeight / uInterval;
        float line = 1.0 - smoothstep(0.0, ${glslFloat(LINE_PX.contour)} * fwidth(f), abs(fract(f - 0.5) - 0.5));
        float cAlpha = uMode3d > 0.5 ? min(1.0, uContourAlpha * 1.55) : uContourAlpha;
        gl_FragColor = vec4(mix(color, uContour, line * cAlpha), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * The context ring's material (design §4.4 TR6, F13): the tile's hillshade from the ring's own normals (`uNormals`, one
 * texel per 40 m sample, filtered), at `CONTEXT_LUMINANCE` of the tile's luminance, with no contours. Under `uFade` (3D)
 * it fades out over its outer `RING_FADE_M`. Both sides, for the skirt under the seam, drawn in one pass: a transparent
 * double-sided material would otherwise draw the 150,000-vertex mesh twice, back faces then front.
 */
export function contextMaterial(normals: THREE.Texture, ring: { e0: number; n0: number; e1: number; n1: number }, grid: { origin_e: number; origin_n: number; cols: number; rows: number; cell_m: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLight: { value: LIGHT.clone() },
      uBase: { value: new THREE.Color(COLORS.terrainBase) },
      uLit: { value: new THREE.Color(COLORS.terrainLit) },
      uLuminance: { value: CONTEXT_LUMINANCE },
      uNormals: { value: normals },
      uOrigin: { value: new THREE.Vector2(grid.origin_e, grid.origin_n) },
      uCell: { value: grid.cell_m },
      uExtent: { value: new THREE.Vector2(grid.cols * grid.cell_m, grid.rows * grid.cell_m) },
      uRing: { value: new THREE.Vector4(ring.e0, ring.n0, ring.e1, ring.n1) },
      uFade: { value: 0 },
      uFadeM: { value: RING_FADE_M },
      uMode3d: { value: 0 },
    },
    transparent: true,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    vertexShader: /* glsl */ `
      varying vec2 vGround;
      void main() {
        vGround = vec2(position.x, -position.z);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      uniform vec3 uBase;
      uniform vec3 uLit;
      uniform float uLuminance;
      uniform sampler2D uNormals;
      uniform vec2 uOrigin;
      uniform float uCell;
      uniform vec2 uExtent;
      uniform vec4 uRing;
      uniform float uFade;
      uniform float uFadeM;
      uniform float uMode3d;
      varying vec2 vGround;
      void main() {
        // Sample (0, 0) sits half a cell in from the texture's corner.
        vec3 rawN = texture2D(uNormals, (vGround - uOrigin + 0.5 * uCell) / uExtent).xyz * 2.0 - 1.0;
        vec3 n = uMode3d > 0.5 ? normalize(vec3(rawN.x * 3.2, rawN.y, rawN.z * 3.2)) : normalize(rawN);
        vec3 lightDir = uMode3d > 0.5 ? normalize(vec3(-0.72, 0.34, 0.60)) : uLight;
        vec3 color = mix(uBase, uLit, clamp(dot(n, lightDir), 0.0, 1.0)) * uLuminance;
        float edge = min(min(vGround.x - uRing.x, uRing.z - vGround.x), min(vGround.y - uRing.y, uRing.w - vGround.y));
        gl_FragColor = vec4(color, mix(1.0, smoothstep(0.0, uFadeM, edge), uFade));
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * The wash's strength for a cell last observed `ageS` seconds ago: full while fresh (under
 * `COVERAGE_FRESH_S`), fading to nothing at `COVERAGE_FADE_S`. A cell never
 * observed has the largest age the query reports, so it washes nothing.
 */
export function coverageFreshness(ageS: number): number {
  return Math.min(1, Math.max(0, (COVERAGE_FADE_S - ageS) / (COVERAGE_FADE_S - COVERAGE_FRESH_S)));
}
