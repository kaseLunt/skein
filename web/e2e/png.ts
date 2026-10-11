import { type Page, expect } from '@playwright/test';
import { inflateSync } from 'node:zlib';

/** An 8-bit RGBA image. */
export interface Rgba {
  width: number;
  height: number;
  data: Uint8Array;
}

/**
 * Decode the PNGs Playwright writes (8-bit RGB or RGBA, not interlaced), for pixel checks without
 * an image library: the IDAT stream, inflated, then each row's filter undone.
 */
export function decodePng(png: Buffer): Rgba {
  let o = 8;
  let width = 0;
  let height = 0;
  let channels = 4;
  const idat: Buffer[] = [];
  while (o < png.length) {
    const len = png.readUInt32BE(o);
    const type = png.toString('latin1', o + 4, o + 8);
    const body = png.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[12] !== 0) throw new Error('only 8-bit, non-interlaced PNGs');
      channels = body[9] === 6 ? 4 : body[9] === 2 ? 3 : 0;
      if (!channels) throw new Error(`PNG colour type ${body[9]} not supported`);
    } else if (type === 'IDAT') {
      idat.push(body);
    }
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = new Uint8Array(width * height * 4);
  const prev = new Uint8Array(stride);
  const cur = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    // PNG defines filter types 0 to 4 only; anything else is a corrupt or misread stream.
    if (filter > 4) throw new Error(`PNG row ${y}: filter type ${filter} not defined`);
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= channels ? cur[x - channels] : 0;
      const b = prev[x];
      const c = x >= channels ? prev[x - channels] : 0;
      let p = v;
      if (filter === 1) p = v + a;
      else if (filter === 2) p = v + b;
      else if (filter === 3) p = v + ((a + b) >> 1);
      else if (filter === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        p = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      cur[x] = p & 255;
    }
    for (let x = 0; x < width; x++) {
      for (let k = 0; k < 3; k++) out[(y * width + x) * 4 + k] = cur[x * channels + k];
      out[(y * width + x) * 4 + 3] = channels === 4 ? cur[x * channels + 3] : 255;
    }
    prev.set(cur);
  }
  return { width, height, data: out };
}

/**
 * A PNG `scale` times the size, each pixel a block, no smoothing, so small type can be inspected: drawn by the page's own
 * canvas, so no image library is needed. The capture specs share it (pre-flight L9).
 */
export async function magnify(page: Page, png: Buffer, scale: number): Promise<Buffer> {
  const big = await page.evaluate(
    async ({ data, k }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width * k;
      canvas.height = img.height * k;
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/png').split(',')[1];
    },
    { data: png.toString('base64'), k: scale },
  );
  return Buffer.from(big, 'base64');
}

/** A screenshot's clip, px from the page's top-left. */
export type Clip = { x: number; y: number; width: number; height: number };

/**
 * The box `selector`'s element draws, as a screenshot's clip: a crop of the strip or the timeline follows the element's box
 * wherever the layout puts it, under the banners or not, never fixed figures. The capture specs share it, as they share
 * `magnify`.
 */
export async function clipOf(page: Page, selector: string): Promise<Clip> {
  const box = await page.locator(selector).boundingBox();
  expect(box, `${selector} on the page`).not.toBeNull();
  return box!;
}

/** The smallest clip holding both. */
export function union(a: Clip, b: Clip): Clip {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}
