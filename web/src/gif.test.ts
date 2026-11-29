import { crc32, inflateSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { encodeGif, encodePalettePng, lzw, quantize } from '../e2e/gif';
import type { Rgba } from '../e2e/png';

/*
 * The GIF and palette-PNG encoders the README's pictures are made with (`e2e/gif.ts`, used by
 * `e2e/capture-readme.spec.ts`), read back by decoders written here from the formats alone: the frames come back as
 * they went in wherever the palette can hold their colours, and near them where it cannot.
 */

/** GIF's LZW, undone: `n` palette indices from `data`, the sub-blocks' bytes joined. */
function unlzw(data: Uint8Array, minCode: number, n: number): Uint8Array {
  const [clear, end] = [1 << minCode, (1 << minCode) + 1];
  const [prefix, suffix, out] = [new Int32Array(4096), new Uint8Array(4096), new Uint8Array(n)];
  let [codeSize, next, prev, first, o, i, acc, bits] = [minCode + 1, end + 1, -1, 0, 0, 0, 0, 0];
  const stack: number[] = [];
  while (o < n) {
    while (bits < codeSize) {
      acc |= data[i++] << bits;
      bits += 8;
    }
    const code = acc & ((1 << codeSize) - 1);
    acc >>>= codeSize;
    bits -= codeSize;
    if (code === clear) {
      [codeSize, next, prev] = [minCode + 1, end + 1, -1];
      continue;
    }
    if (code === end) break;
    let cur = code;
    // A code not yet in the table is the one about to be made: the last string and its own first byte.
    if (code >= next) {
      stack.push(first);
      cur = prev;
    }
    while (cur > end) {
      stack.push(suffix[cur]);
      cur = prefix[cur];
    }
    first = cur;
    stack.push(cur);
    while (stack.length > 0) out[o++] = stack.pop()!;
    if (prev >= 0 && next < 4096) {
      [prefix[next], suffix[next]] = [prev, first];
      next++;
      if (next === 1 << codeSize && codeSize < 12) codeSize++;
    }
    prev = code;
  }
  return out;
}

/** A GIF's frames as a viewer shows them, each composed over the one before, with its delay and whether it loops. */
function decodeGif(gif: Buffer): { width: number; height: number; loops: boolean; delays: number[]; frames: Uint8Array[] } {
  expect(gif.toString('latin1', 0, 6)).toBe('GIF89a');
  const [width, height] = [gif.readUInt16LE(6), gif.readUInt16LE(8)];
  expect(gif[10]).toBe(0xf7);
  const palette = gif.subarray(13, 13 + 768);
  let o = 13 + 768;
  const blocks = () => {
    const parts: Buffer[] = [];
    while (gif[o] !== 0) {
      parts.push(gif.subarray(o + 1, o + 1 + gif[o]));
      o += 1 + gif[o];
    }
    o++;
    return Buffer.concat(parts);
  };
  const screen = new Uint8Array(width * height);
  const out = { width, height, loops: false, delays: [] as number[], frames: [] as Uint8Array[] };
  let transparent = -1;
  while (gif[o] !== 0x3b) {
    if (gif[o] === 0x21 && gif[o + 1] === 0xf9) {
      // The graphic control: disposal 1 (leave in place), the delay, and the transparent index when its flag is set.
      expect(gif[o + 3] >> 2).toBe(1);
      out.delays.push(gif.readUInt16LE(o + 4));
      transparent = gif[o + 3] & 1 ? gif[o + 6] : -1;
      o += 8;
    } else if (gif[o] === 0x21) {
      o += 2;
      if (blocks().toString('latin1', 0, 11) === 'NETSCAPE2.0') out.loops = true;
    } else {
      expect(gif[o]).toBe(0x2c);
      const [x0, y0, w, h] = [gif.readUInt16LE(o + 1), gif.readUInt16LE(o + 3), gif.readUInt16LE(o + 5), gif.readUInt16LE(o + 7)];
      const minCode = gif[o + 10];
      o += 11;
      const pixels = unlzw(blocks(), minCode, w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (pixels[y * w + x] !== transparent) screen[(y0 + y) * width + x0 + x] = pixels[y * w + x];
      const rgb = new Uint8Array(width * height * 3);
      for (let p = 0; p < screen.length; p++) rgb.set(palette.subarray(screen[p] * 3, screen[p] * 3 + 3), p * 3);
      out.frames.push(rgb);
    }
  }
  return out;
}

/** Frames of `colours` colours, each a tenth changed from the one before, the fourth the third again; from a fixed seed. */
function frames(width: number, height: number, n: number, colours: number): Rgba[] {
  let seed = 12345;
  const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  // Colours a five-bit channel holds exactly, as the palette writes them: v << 3 | v >> 2.
  const exact = () => {
    const v = Math.floor(random() * 32);
    return (v << 3) | (v >> 2);
  };
  const table = Array.from({ length: colours }, () => [exact(), exact(), exact()]);
  const out: Rgba[] = [];
  for (let f = 0; f < n; f++) {
    const data = new Uint8Array(width * height * 4);
    for (let p = 0; p < width * height; p++) {
      const keep = f > 0 && (f === 3 || random() > 0.1);
      const c = keep ? out[f - 1].data.subarray(p * 4, p * 4 + 3) : table[Math.floor(random() * colours)];
      data.set([c[0], c[1], c[2], 255], p * 4);
    }
    out.push({ width, height, data });
  }
  return out;
}

const worst = (got: Uint8Array, want: Rgba) => {
  let d = 0;
  for (let p = 0; p < want.width * want.height; p++) for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(got[p * 3 + k] - want.data[p * 4 + k]));
  return d;
};

describe('the GIF the README’s animation is written as (e2e/gif.ts)', () => {
  test('frames of colours the palette can hold come back exactly: every frame, its delay, looping, the screen’s size; a frame that changes nothing still takes its time', () => {
    const want = frames(97, 61, 7, 40);
    const got = decodeGif(encodeGif(want, 10));
    expect([got.width, got.height, got.loops, got.frames.length, got.delays]).toEqual([97, 61, true, 7, [10, 10, 10, 10, 10, 10, 10]]);
    expect(got.frames.map((f, i) => worst(f, want[i]))).toEqual([0, 0, 0, 0, 0, 0, 0]);
    // The frames differ from one another, so the test would see a frame left out or shown twice.
    expect(worst(got.frames[1], want[0])).toBeGreaterThan(0);
    expect(worst(got.frames[3], want[2])).toBe(0);
  });

  test('more colours than the palette holds come back near: each pixel within a few five-bit steps of its own', () => {
    const want = frames(97, 61, 4, 300);
    const got = decodeGif(encodeGif(want, 10));
    const off = got.frames.map((f, i) => worst(f, want[i]));
    expect(off.every((d) => d > 0 && d <= 40), String(off)).toBe(true);
  });

  test('the palette keeps the last index free, gives every colour of the frames an index, and a lone colour its own value', () => {
    const one: Rgba = { width: 2, height: 1, data: new Uint8Array([255, 0, 132, 255, 0, 0, 0, 255]) };
    const { palette, index } = quantize([one], 255);
    const at = (r: number, g: number, b: number) => index[((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)];
    expect([...palette.subarray(at(255, 0, 132) * 3, at(255, 0, 132) * 3 + 3)]).toEqual([255, 0, 132]);
    expect([...palette.subarray(at(0, 0, 0) * 3, at(0, 0, 0) * 3 + 3)]).toEqual([0, 0, 0]);
    expect(at(255, 0, 132)).not.toBe(at(0, 0, 0));
    const many = frames(64, 64, 1, 300);
    expect(Math.max(...quantize(many, 255).index)).toBeLessThan(255);
  });

  test('LZW: a long run of one index packs small, and a table that fills is started again and still read back', () => {
    expect(lzw(new Uint8Array(5000), 8).length).toBeLessThan(200);
    // Noise fills the 4,096-entry table several times over.
    let seed = 7;
    const noise = Uint8Array.from({ length: 60_000 }, () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16 & 255);
    const coded = lzw(noise, 8);
    const joined: number[] = [];
    for (let o = 0; coded[o] !== 0; o += 1 + coded[o]) joined.push(...coded.subarray(o + 1, o + 1 + coded[o]));
    expect([...unlzw(Uint8Array.from(joined), 8, noise.length)]).toEqual([...noise]);
  });

  test('a palette PNG: its chunks in order, each with its checksum, and its pixels back as they went in', () => {
    const [want] = frames(97, 61, 1, 40);
    const png = encodePalettePng(want);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const chunks: Record<string, Buffer> = {};
    const order: string[] = [];
    for (let o = 8; o < png.length; ) {
      const [length, type] = [png.readUInt32BE(o), png.toString('latin1', o + 4, o + 8)];
      expect(png.readUInt32BE(o + 8 + length), `${type}'s checksum`).toBe(crc32(png.subarray(o + 4, o + 8 + length)));
      chunks[type] = png.subarray(o + 8, o + 8 + length);
      order.push(type);
      o += 12 + length;
    }
    expect(order).toEqual(['IHDR', 'PLTE', 'IDAT', 'IEND']);
    // 97 × 61, eight bits, colour type 3 (palette), no interlace; 256 palette entries.
    expect([chunks.IHDR.readUInt32BE(0), chunks.IHDR.readUInt32BE(4), ...chunks.IHDR.subarray(8)]).toEqual([97, 61, 8, 3, 0, 0, 0]);
    expect(chunks.PLTE.length).toBe(768);
    const rows = inflateSync(chunks.IDAT);
    expect(rows.length).toBe((97 + 1) * 61);
    let off = 0;
    for (let y = 0; y < 61; y++) {
      expect(rows[y * 98]).toBe(0);
      for (let x = 0; x < 97; x++) {
        const i = rows[y * 98 + 1 + x];
        for (let k = 0; k < 3; k++) off = Math.max(off, Math.abs(chunks.PLTE[i * 3 + k] - want.data[(y * 97 + x) * 4 + k]));
      }
    }
    expect(off).toBe(0);
  });
});
