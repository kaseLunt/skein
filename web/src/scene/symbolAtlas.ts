import * as THREE from 'three';
import { MASK_INK } from './palette';
import { BOX_PX, HALO_PX, SYMBOLS, type Shape, type SymbolSpec } from './symbolGeometry';

/** Atlas cells are rasterized at this many pixels per CSS pixel: crisp up to a 2× display; the readability suite reads the cells at it. */
export const ATLAS_SCALE = 2;
/** Cells per atlas row. */
export const ATLAS_COLS = 4;
/**
 * A dashed shape's dash and gap, CSS px: the atlas's, and a list row's glyph drawn from the same shapes (`SymbolGlyph`). None
 * is dashed today: a dashed 2525D frame is status 1, planned, which no symbol here is (TR1; `SIDC`).
 */
export const DASH_PX = [4, 3];

/**
 * Bake every symbol once into a texture: red is the frame's coverage (drawn in the instance's
 * tint), green its halo (drawn in the background color) and blue the attention mark (drawn in
 * the attention color). Each channel is painted in `MASK_INK` and only its coverage is kept, so
 * no color is baked in. Built once at startup; the frame loop only indexes cells.
 */
export function buildSymbolAtlas(): THREE.DataTexture {
  const cell = BOX_PX * ATLAS_SCALE;
  const rows = Math.ceil(SYMBOLS.length / ATLAS_COLS);
  const width = cell * ATLAS_COLS;
  const height = cell * rows;
  const data = new Uint8Array(width * height * 4);
  const canvas = document.createElement('canvas');
  canvas.width = cell;
  canvas.height = cell;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2D canvas for the symbol atlas');
  ctx.scale(ATLAS_SCALE, ATLAS_SCALE);

  const coverage = (draw: () => void): Uint8ClampedArray => {
    ctx.clearRect(0, 0, BOX_PX, BOX_PX);
    draw();
    return ctx.getImageData(0, 0, cell, cell).data;
  };
  const trace = (s: Shape) => {
    ctx.beginPath();
    s.points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    if (s.closed) ctx.closePath();
  };
  /** Stroke `shapes`, widened by `extra` px on each side for the halo, which `backed` also fills. */
  const paint = (shapes: Shape[], extra: number, backed = false) => {
    ctx.fillStyle = MASK_INK;
    ctx.strokeStyle = MASK_INK;
    ctx.lineJoin = 'round';
    for (const s of shapes) {
      trace(s);
      if (s.fill > 0 || backed) {
        ctx.globalAlpha = backed ? 1 : s.fill;
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.setLineDash(s.dashed && extra === 0 ? DASH_PX : []);
      // The arch's legs and a badge's strokes end round (ruling 1). An open shape's `fill()` above closes it, so the held
      // fill and the backing close the arch along its base while no stroke does.
      ctx.lineCap = s.closed ? 'butt' : 'round';
      ctx.lineWidth = s.width + 2 * extra;
      ctx.stroke();
    }
  };

  SYMBOLS.forEach((spec: SymbolSpec, i) => {
    const glyph = coverage(() => paint(spec.shapes, 0));
    const halo = spec.halo ? coverage(() => paint([...spec.shapes, ...spec.attention], HALO_PX, spec.backed)) : null;
    const mark = spec.attention.length > 0 ? coverage(() => paint(spec.attention, 0)) : null;
    const x0 = (i % ATLAS_COLS) * cell;
    const y0 = Math.floor(i / ATLAS_COLS) * cell;
    for (let y = 0; y < cell; y++) {
      for (let x = 0; x < cell; x++) {
        const src = (y * cell + x) * 4 + 3;
        const dst = ((y0 + y) * width + x0 + x) * 4;
        data[dst] = glyph[src];
        data[dst + 1] = halo ? halo[src] : 0;
        data[dst + 2] = mark ? mark[src] : 0;
        data[dst + 3] = 255;
      }
    }
  });

  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}
