import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

/* The asset budgets of design §7 that a file's size decides (build notes §8: `ls -l`). */
const SRC = fileURLToPath(new URL('.', import.meta.url));

/** A JPEG's frame header (SOF0 to SOF2): its component count and size; null when there is none or it is no JPEG. */
function jpegFrame(b: Buffer): { components: number; width: number; height: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  // Segments start after the SOI marker (FF D8); each is FF, a marker byte and a big-endian length that counts itself.
  for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + b.readUInt16BE(i + 2)) {
    const marker = b[i + 1];
    if (marker >= 0xc0 && marker <= 0xc2) return { components: b[i + 9], height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
  }
  return null;
}

describe('asset budgets (design §7)', () => {
  test('the committed Plex files take at most 250 KB', () => {
    const dir = join(SRC, 'fonts');
    const bytes = readdirSync(dir).filter((f) => f.endsWith('.woff2')).reduce((n, f) => n + statSync(join(dir, f)).size, 0);
    console.log(`fonts: ${bytes} B`);
    expect(bytes).toBeGreaterThan(0);
    expect(bytes).toBeLessThanOrEqual(250_000);
  });

  test('the context ring takes at most 1.2 MB, and tile.json never names it', () => {
    const tile = join(SRC, '../../scenarios/tiles/valley-of-fire');
    const bytes = statSync(join(tile, 'context.u16')).size;
    console.log(`context: ${bytes} B`);
    expect([bytes, bytes <= 1_200_000]).toEqual([768 * 768 * 2, true]);
    expect(readFileSync(join(tile, 'tile.json'), 'utf8')).not.toMatch(/context/);
  });

  test('the imagery takes at most 1.6 MB in four gray 2048 px JPEGs, each the one its header checksums, and tile.json never names it (design §7; notes §6, the gray test)', () => {
    const tile = join(SRC, '../../scenarios/tiles/valley-of-fire');
    const header = JSON.parse(readFileSync(join(tile, 'imagery.json'), 'utf8')) as { px: number; tiles: { file: string; bytes: number; sha256: string }[] };
    let bytes = 0;
    for (const t of header.tiles) {
      const b = readFileSync(join(tile, t.file));
      bytes += b.length;
      const sha256 = createHash('sha256').update(b).digest('hex');
      expect([t.file, b.length, sha256, jpegFrame(b)]).toEqual([t.file, t.bytes, t.sha256, { components: 1, width: header.px, height: header.px }]);
    }
    console.log(`imagery: ${bytes} B`);
    expect([header.tiles.map((t) => t.file), bytes <= 1_600_000]).toEqual([['imagery-sw.jpg', 'imagery-se.jpg', 'imagery-nw.jpg', 'imagery-ne.jpg'], true]);
    expect(readFileSync(join(tile, 'tile.json'), 'utf8')).not.toMatch(/imagery/);
  });

  test("the frame check reads a color JPEG's three components past its other segments, so color never passes as gray", () => {
    // SOI, a 16-byte APP0 to step over, then SOF0: 8 bits, 64 rows, 32 columns, three components.
    const app0 = [0xff, 0xe0, 0x00, 0x10, ...Buffer.from('JFIF\0', 'latin1'), 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
    const sof0 = [0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x40, 0x00, 0x20, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01];
    expect(jpegFrame(Buffer.from([0xff, 0xd8, ...app0, ...sof0]))).toEqual({ components: 3, width: 32, height: 64 });
    expect(jpegFrame(Buffer.from([0xff, 0xd8, ...app0]))).toBeNull();
    // Without the start-of-image marker it is no JPEG, whatever segments follow.
    expect(jpegFrame(Buffer.from([0x00, 0x00, ...app0, ...sof0]))).toBeNull();
  });
});
