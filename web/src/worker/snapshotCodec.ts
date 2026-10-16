/**
 * A worker-private, independently decodable checkpoint. Engine snapshot bytes and their format
 * are unchanged. Only `bytes` is retained; its backing buffer is exactly its byteLength, so the
 * timeline's budget counts the storage it actually owns. Incompressible snapshots stay raw.
 */
export interface RetainedSnapshot {
  readonly bytes: Uint8Array;
  readonly packed: boolean;
}

/**
 * Packed blocks start with a little-endian u32 original length. A control below 128 introduces
 * 1–128 literal bytes; otherwise it introduces a 4–131 byte match and a little-endian u16
 * backward distance (1–65535). References can overlap, but never depend on another checkpoint.
 * A hash table keeps only the latest candidate for a four-byte sequence. Skipping positions
 * inside matches bounds the work without needing a dictionary retained between snapshots.
 */
export function packSnapshot(input: Uint8Array): RetainedSnapshot {
  const raw = (): RetainedSnapshot => ({ bytes: new Uint8Array(input), packed: false });
  if (input.length < 8) return raw();
  const output = new Uint8Array(input.length + Math.ceil(input.length / 128) + 4);
  new DataView(output.buffer).setUint32(0, input.length, true);
  const table = new Int32Array(65536).fill(-1);
  const hash = (p: number) => Math.imul(input[p] | (input[p + 1] << 8) | (input[p + 2] << 16) | (input[p + 3] << 24), 0x9e3779b1) >>> 16;
  let position = 0;
  let literalStart = 0;
  let written = 4;
  const literals = (end: number) => {
    while (literalStart < end) {
      const length = Math.min(128, end - literalStart);
      output[written++] = length - 1;
      output.set(input.subarray(literalStart, literalStart + length), written);
      written += length;
      literalStart += length;
    }
  };
  while (position + 4 <= input.length) {
    const key = hash(position);
    const previous = table[key];
    table[key] = position;
    let length = 0;
    if (previous >= 0 && position - previous <= 65535) {
      const limit = Math.min(131, input.length - position);
      while (length < limit && input[previous + length] === input[position + length]) length++;
    }
    if (length < 4) {
      position++;
      continue;
    }
    literals(position);
    const distance = position - previous;
    output[written++] = 128 + length - 4;
    output[written++] = distance & 255;
    output[written++] = distance >>> 8;
    position += length;
    literalStart = position;
  }
  literals(input.length);
  return written < input.length ? { bytes: output.slice(0, written), packed: true } : raw();
}

/** Restore owned engine bytes, validating token boundaries and advertised size before use. */
export function unpackSnapshot(snapshot: RetainedSnapshot): Uint8Array {
  const input = snapshot.bytes;
  if (!snapshot.packed) return new Uint8Array(input);
  const invalid = () => new Error('invalid retained snapshot block');
  if (input.length < 4) throw invalid();
  const size = new DataView(input.buffer, input.byteOffset, input.byteLength).getUint32(0, true);
  const payload = input.length - 4;
  // A three-byte reference expands to at most 131 bytes. Two leftover bytes can encode one
  // literal. Reject impossible expansion before allocating from the untrusted length header.
  const maximum = Math.floor(payload / 3) * 131 + (payload % 3 === 2 ? 1 : 0);
  if (size > maximum) throw invalid();
  const output = new Uint8Array(size);
  let read = 4;
  let written = 0;
  while (read < input.length) {
    const control = input[read++];
    if (control < 128) {
      const length = control + 1;
      if (read + length > input.length || written + length > size) throw invalid();
      output.set(input.subarray(read, read + length), written);
      read += length;
      written += length;
    } else {
      const length = control - 128 + 4;
      if (read + 2 > input.length || written + length > size) throw invalid();
      const distance = input[read++] | (input[read++] << 8);
      if (distance === 0 || distance > written) throw invalid();
      for (let n = 0; n < length; n++) {
        output[written] = output[written - distance];
        written++;
      }
    }
  }
  if (written !== size) throw invalid();
  return output;
}
