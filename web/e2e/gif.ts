import { crc32, deflateSync } from 'node:zlib';
import type { Rgba } from './png';

/*
 * An animated GIF and a palette PNG from RGBA frames, with no image library: the README's pictures are made by the
 * capture spec beside this file (`capture-readme.spec.ts`). One palette serves every frame, by median cut over the
 * frames' colours at five bits a channel. In the GIF each frame after the first holds only the pixels that changed, the
 * rest transparent over the frame before, inside the changed pixels' bounding box, and the pixels are LZW-coded as GIF89a
 * asks. The PNG is the same palette's indices, deflated: about half the bytes of the browser's own screenshot.
 */

/** The palette's last index is kept for "unchanged since the frame before". */
const TRANSPARENT = 255;

/** An 8-bit colour's place in the histogram: five bits a channel. */
export const bin = (r: number, g: number, b: number) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
/** Channel `a` (0 red, 1 green, 2 blue) of a five-bit colour. */
const channel = (c: number, a: number) => (c >> (10 - 5 * a)) & 31;

/**
 * Up to `size` colours for `frames` by median cut: the frames' five-bit colours are parted into boxes, the box with the
 * most pixels across its widest channel split at its median pixel until there are `size`; a box's colour is the mean
 * of its pixels'. Returns the palette, three bytes a colour, and each five-bit colour's index in it.
 */
export function quantize(frames: readonly Rgba[], size: number): { palette: Uint8Array; index: Uint8Array } {
  const count = new Uint32Array(1 << 15);
  for (const f of frames) for (let i = 0; i < f.data.length; i += 4) count[bin(f.data[i], f.data[i + 1], f.data[i + 2])]++;
  interface Box {
    colours: number[];
    pixels: number;
    axis: number;
    extent: number;
  }
  const box = (colours: number[]): Box => {
    let [axis, extent, pixels] = [0, 0, 0];
    for (let a = 0; a < 3; a++) {
      let [lo, hi] = [31, 0];
      for (const c of colours) {
        const v = channel(c, a);
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (hi - lo > extent) [axis, extent] = [a, hi - lo];
    }
    for (const c of colours) pixels += count[c];
    return { colours, pixels, axis, extent };
  };
  const present: number[] = [];
  for (let c = 0; c < count.length; c++) if (count[c] > 0) present.push(c);
  const boxes = [box(present)];
  while (boxes.length < size) {
    // The box to split: the one whose pixels spread furthest, by its pixel count times its widest channel's extent.
    let at = -1;
    for (let i = 0; i < boxes.length; i++) if (boxes[i].extent > 0 && (at < 0 || boxes[i].pixels * boxes[i].extent > boxes[at].pixels * boxes[at].extent)) at = i;
    if (at < 0) break;
    const b = boxes[at];
    const sorted = [...b.colours].sort((x, y) => channel(x, b.axis) - channel(y, b.axis) || x - y);
    // Cut where the channel's value changes, at the change nearest the median pixel, so both halves hold colours.
    let [cut, seen, best] = [1, 0, Infinity];
    for (let i = 1; i < sorted.length; i++) {
      seen += count[sorted[i - 1]];
      if (channel(sorted[i], b.axis) === channel(sorted[i - 1], b.axis)) continue;
      const off = Math.abs(seen - b.pixels / 2);
      if (off < best) [cut, best] = [i, off];
    }
    boxes.splice(at, 1, box(sorted.slice(0, cut)), box(sorted.slice(cut)));
  }
  const palette = new Uint8Array(256 * 3);
  const index = new Uint8Array(1 << 15);
  boxes.forEach((b, i) => {
    const sum = [0, 0, 0];
    for (const c of b.colours) {
      index[c] = i;
      // A five-bit value as eight bits, its top bits repeated below: 31 is 255.
      for (let a = 0; a < 3; a++) sum[a] += count[c] * ((channel(c, a) << 3) | (channel(c, a) >> 2));
    }
    for (let a = 0; a < 3; a++) palette[i * 3 + a] = Math.round(sum[a] / b.pixels);
  });
  return { palette, index };
}

/** `pixels`, palette indices, LZW-coded with GIF's variable code size from `minCode` bits, in sub-blocks of 255 bytes. */
export function lzw(pixels: Uint8Array, minCode: number): Buffer {
  const [clear, end] = [1 << minCode, (1 << minCode) + 1];
  let [codeSize, next] = [minCode + 1, end + 1];
  let dict = new Map<number, number>();
  const bytes: number[] = [];
  let [acc, bits] = [0, 0];
  const emit = (code: number) => {
    acc |= code << bits;
    bits += codeSize;
    while (bits >= 8) {
      bytes.push(acc & 255);
      acc >>>= 8;
      bits -= 8;
    }
  };
  emit(clear);
  let prefix = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const k = pixels[i];
    const key = (prefix << 8) | k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
      continue;
    }
    emit(prefix);
    if (next === 4096) {
      // The table is full: start it again.
      emit(clear);
      [codeSize, next] = [minCode + 1, end + 1];
      dict = new Map();
    } else {
      // The code size grows as the entry about to be made would no longer fit it: the decoder, one entry behind, grows
      // its own on reading the next code.
      if (next >= 1 << codeSize) codeSize++;
      dict.set(key, next++);
    }
    prefix = k;
  }
  emit(prefix);
  emit(end);
  if (bits > 0) bytes.push(acc & 255);
  const blocks: number[] = [];
  for (let i = 0; i < bytes.length; i += 255) {
    const n = Math.min(255, bytes.length - i);
    blocks.push(n);
    for (let j = 0; j < n; j++) blocks.push(bytes[i + j]);
  }
  blocks.push(0);
  return Buffer.from(blocks);
}

const u16 = (n: number) => [n & 255, (n >> 8) & 255];

/** `frames`, all of one size, as a GIF that loops for ever, each frame shown `delayCs` hundredths of a second. */
export function encodeGif(frames: readonly Rgba[], delayCs: number): Buffer {
  const { width, height } = frames[0];
  const { palette, index } = quantize(frames, TRANSPARENT);
  const out: Buffer[] = [
    Buffer.from('GIF89a', 'latin1'),
    // The logical screen: its size, a global table of 256 colours at eight bits a channel, background 0, no aspect.
    Buffer.from([...u16(width), ...u16(height), 0xf7, 0, 0]),
    Buffer.from(palette),
    // Loop for ever (the NETSCAPE2.0 application extension).
    Buffer.from([0x21, 0xff, 11, ...Buffer.from('NETSCAPE2.0', 'latin1'), 3, 1, 0, 0, 0]),
  ];
  let shown: Uint8Array | null = null;
  for (const f of frames) {
    if (f.width !== width || f.height !== height) throw new Error('every frame of a GIF has the screen’s size');
    const now = new Uint8Array(width * height);
    for (let p = 0; p < now.length; p++) now[p] = index[bin(f.data[p * 4], f.data[p * 4 + 1], f.data[p * 4 + 2])];
    // What changed since the frame shown: its bounding box, and inside it the unchanged pixels left transparent.
    let [x0, y0, x1, y1] = shown === null ? [0, 0, width - 1, height - 1] : [width, height, -1, -1];
    if (shown !== null) {
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (now[y * width + x] === shown[y * width + x]) continue;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
      // Nothing changed: one transparent pixel, so the frame still takes its time.
      if (x1 < 0) [x0, y0, x1, y1] = [0, 0, 0, 0];
    }
    const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
    const pixels = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y0 + y) * width + x0 + x;
        pixels[y * w + x] = shown !== null && now[p] === shown[p] ? TRANSPARENT : now[p];
      }
    }
    out.push(
      // The graphic control: leave this frame in place for the next, with the transparent index after the first.
      Buffer.from([0x21, 0xf9, 4, shown === null ? 0x04 : 0x05, ...u16(delayCs), TRANSPARENT, 0]),
      Buffer.from([0x2c, ...u16(x0), ...u16(y0), ...u16(w), ...u16(h), 0]),
      Buffer.from([8]),
      lzw(pixels, 8),
    );
    shown = now;
  }
  out.push(Buffer.from([0x3b]));
  return Buffer.concat(out);
}

/** `image` as a PNG of 256 palette colours (colour type 3, eight bits, no filter), its palette by `quantize`. */
export function encodePalettePng(image: Rgba): Buffer {
  const { width, height, data } = image;
  const { palette, index } = quantize([image], 256);
  // Each row: a filter byte, 0 for none, then one index a pixel.
  const rows = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      rows[y * (width + 1) + 1 + x] = index[bin(data[p], data[p + 1], data[p + 2])];
    }
  }
  const chunk = (type: string, body: Buffer) => {
    const [head, typed, sum] = [Buffer.alloc(4), Buffer.concat([Buffer.from(type, 'latin1'), body]), Buffer.alloc(4)];
    head.writeUInt32BE(body.length);
    sum.writeUInt32BE(crc32(typed));
    return Buffer.concat([head, typed, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 3, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('PLTE', Buffer.from(palette)), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
