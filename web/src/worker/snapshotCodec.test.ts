import { Buffer } from 'node:buffer';
import { describe, expect, test } from 'vitest';
import { packSnapshot, unpackSnapshot, type RetainedSnapshot } from './snapshotCodec';

/** Independent deterministic byte fixtures; no simulation randomness is involved. */
function noise(length: number): Uint8Array {
  let state = 0x12345678;
  return Uint8Array.from({ length }, () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state & 255;
  });
}

/** Hand-written codec blocks: a four-byte output size followed by literal/reference tokens. */
function block(length: number, tokens: number[]): RetainedSnapshot {
  const bytes = new Uint8Array(4 + tokens.length);
  new DataView(bytes.buffer).setUint32(0, length, true);
  bytes.set(tokens, 4);
  return { bytes, packed: true };
}

describe('private worker snapshot packing', () => {
  test('restores exact bytes across literal, match and 64 KiB window boundaries', () => {
    for (const length of [0, 1, 2, 3, 4, 5, 127, 128, 129, 130, 131, 132, 65534, 65535, 65536, 131075]) {
      const fixtures = [new Uint8Array(length), noise(length), Uint8Array.from({ length }, (_, i) => i % 251)];
      for (const input of fixtures) {
        const retained = packSnapshot(input);
        expect(unpackSnapshot(retained)).toEqual(input);
        expect(retained.bytes.byteLength).toBeLessThanOrEqual(input.byteLength);
        expect(retained.bytes.byteOffset).toBe(0);
        expect(retained.bytes.buffer.byteLength).toBe(retained.bytes.byteLength);
      }
    }
  });

  test('uses raw bytes when packing would not save space, including tiny inputs', () => {
    for (const input of [new Uint8Array(), Uint8Array.of(1, 2, 3, 4), noise(4096)]) {
      const retained = packSnapshot(input);
      expect(retained.packed).toBe(false);
      expect(retained.bytes).toEqual(input);
    }
    const repeated = new Uint8Array(4096).fill(137);
    const retained = packSnapshot(repeated);
    expect(retained.packed).toBe(true);
    expect(retained.bytes.byteLength).toBeLessThan(repeated.byteLength / 10);
    expect(unpackSnapshot(retained)).toEqual(repeated);
  });

  test('owns exact backing storage for offset inputs and never aliases restored bytes', () => {
    for (const input of [noise(1000), new Uint8Array(1000).fill(23)]) {
      const backing = new Uint8Array(100_000).fill(99);
      backing.set(input, 53);
      const retained = packSnapshot(backing.subarray(53, 53 + input.length));
      backing.fill(0);
      const restored = unpackSnapshot(retained);
      expect(restored).toEqual(input);
      restored.fill(8);
      expect(unpackSnapshot(retained)).toEqual(input);
      expect(retained.bytes.buffer.byteLength).toBe(retained.bytes.byteLength);
    }
  });

  test('copies raw Buffer views rather than retaining their pooled backing storage', () => {
    const backing = Buffer.alloc(8192, 91);
    backing.set([1, 2, 3], 33);
    const retained = packSnapshot(backing.subarray(33, 36));
    backing.fill(0);
    expect(retained.packed).toBe(false);
    expect(retained.bytes).toEqual(Uint8Array.of(1, 2, 3));
    expect(retained.bytes.buffer.byteLength).toBe(3);
    const raw = { bytes: Buffer.from([4, 5, 6]), packed: false };
    const decoded = unpackSnapshot(raw);
    decoded.fill(0);
    expect([...raw.bytes]).toEqual([4, 5, 6]);
    expect(decoded.buffer.byteLength).toBe(3);
  });

  test('decodes overlapping references and encoded views with nonzero byte offsets', () => {
    // Literal abc, then a six-byte overlapping copy at distance three: abcabcabc.
    const packed = block(9, [2, 97, 98, 99, 130, 3, 0]);
    const backing = new Uint8Array(packed.bytes.length + 19);
    backing.set(packed.bytes, 11);
    const offset = { bytes: backing.subarray(11, 11 + packed.bytes.length), packed: true };
    expect(new TextDecoder().decode(unpackSnapshot(offset))).toBe('abcabcabc');
    expect(unpackSnapshot(block(132, [0, 7, 255, 1, 0]))).toEqual(new Uint8Array(132).fill(7));
  });

  test('rejects truncated, overlong and impossible blocks before returning any bytes', () => {
    const malformed: RetainedSnapshot[] = [
      { bytes: new Uint8Array(3), packed: true },
      block(1, []),
      block(0, [0, 7]),
      block(4, [3, 1, 2, 3]), // truncated literal
      block(1, [1, 7, 8]), // literal exceeds declared output
      block(4, [128, 1]), // truncated reference
      block(4, [128, 1, 0]), // reference before any output
      block(5, [0, 7, 128, 0, 0]), // zero distance
      block(5, [0, 7, 128, 2, 0]), // distance beyond output
      block(4, [0, 7, 128, 1, 0]), // reference exceeds output
      block(6, [0, 7, 128, 1, 0]), // output ends too soon
      block(1, [0, 7, 0, 8]), // trailing output
      block(0xffffffff, [0, 7]), // huge declared allocation from a tiny payload
    ];
    for (const bytes of malformed) expect(() => unpackSnapshot(bytes)).toThrow(/snapshot/i);
  });
});
