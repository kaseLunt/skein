import * as THREE from 'three';

/** Dark tactical terrain: hillshade from the surface normal plus contour lines every `interval` meters. */
export function terrainMaterial(interval = 50): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLight: { value: new THREE.Vector3(-0.5, 0.8, 0.35).normalize() },
      uInterval: { value: interval },
      uBase: { value: new THREE.Color('#1b232c') },
      uLit: { value: new THREE.Color('#56616c') },
      uContour: { value: new THREE.Color('#8a98a6') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying float vHeight;
      void main() {
        vNormal = normal;
        vHeight = position.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      uniform float uInterval;
      uniform vec3 uBase;
      uniform vec3 uLit;
      uniform vec3 uContour;
      varying vec3 vNormal;
      varying float vHeight;
      void main() {
        float shade = clamp(dot(normalize(vNormal), uLight), 0.0, 1.0);
        vec3 color = mix(uBase, uLit, shade);
        float f = vHeight / uInterval;
        float line = 1.0 - smoothstep(0.0, 1.5 * fwidth(f), abs(fract(f - 0.5) - 0.5));
        gl_FragColor = vec4(mix(color, uContour, line * 0.35), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
