import * as THREE from 'three';
import { COLORS, CONTOUR_ALPHA, FRESH_S } from './palette';
import { CELL_UV_GLSL } from './searchGrid';

/**
 * Under the View-as lens, a cell the drone knows was just observed is washed this far toward white
 * (mixed on linear channels): visible against the unwashed ground, with the roads still legible
 * over it (`readability.test.ts` holds both).
 */
export const COVERAGE_WASH = 0.025;
/** The wash fades out over this age, s: a cell last observed two minutes ago reads as unobserved. */
export const COVERAGE_FADE_S = 120;

/**
 * Dark tactical terrain: hillshade from the surface normal plus contour lines every `interval`
 * meters. Relief comes through light, not hue (spec §9 rule 1), and the lit side stays below
 * every symbol in luminance. Under the View-as lens (`uCoverageOn`), `uCoverage` (one byte of
 * freshness per search cell, `uGrid` cells of `uCellM` m, set from the engine's resolved grid)
 * washes each cell toward white by how recently the viewed drone knows it was observed: luminance
 * only, so the staleness ramp stays the one hue ramp.
 */
export function terrainMaterial(interval = 50): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLight: { value: new THREE.Vector3(-0.5, 0.8, 0.35).normalize() },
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
      varying vec3 vNormal;
      varying float vHeight;
      varying vec2 vGround;
      ${CELL_UV_GLSL}
      void main() {
        float shade = clamp(dot(normalize(vNormal), uLight), 0.0, 1.0);
        vec3 color = mix(uBase, uLit, shade);
        if (uCoverageOn > 0.5) {
          float fresh = texture2D(uCoverage, cellUv(vGround, uGrid, uCellM)).r;
          color = mix(color, uWash, uWashAlpha * fresh);
        }
        float f = vHeight / uInterval;
        float line = 1.0 - smoothstep(0.0, 1.5 * fwidth(f), abs(fract(f - 0.5) - 0.5));
        gl_FragColor = vec4(mix(color, uContour, line * uContourAlpha), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * The wash's strength for a cell last observed `ageS` seconds ago: full while fresh (under
 * `FRESH_S`, the staleness ramp's fresh), fading to nothing at `COVERAGE_FADE_S`. A cell never
 * observed has the largest age the query reports, so it washes nothing.
 */
export function coverageFreshness(ageS: number): number {
  return Math.min(1, Math.max(0, (COVERAGE_FADE_S - ageS) / (COVERAGE_FADE_S - FRESH_S)));
}
