import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { STEPS } from '../guide/steps';
import type { SimEvent } from '../transport/types';
import { packSnapshot, unpackSnapshot } from './snapshotCodec';
import { decodeCheckpoint, encodeCheckpoint } from './tourCheckpoint';

describe('tour checkpoint binary container', () => {
  const sampleEvents: SimEvent[] = [
    { tick: 42, kind: { TrackConfirmed: { track: { origin: 1, seq: 0 }, number: 1 } } },
    { tick: 120, kind: { Custody: { drone: 5, track: { origin: 1, seq: 0 }, from: null, number: 1 } } },
  ];

  test('round-trips metadata, events, and packed snapshot bytes', () => {
    const raw = new Uint8Array(4096);
    for (let i = 0; i < raw.length; i++) raw[i] = i % 37;
    const packed = packSnapshot(raw);
    const encoded = encodeCheckpoint(
      { engineVersion: '0.3.2', scenario: '/valley-watch.json', seed: '1', tick: 3630, events: sampleEvents },
      packed,
    );
    const decoded = decodeCheckpoint(encoded);
    expect({
      engineVersion: decoded.engineVersion,
      scenario: decoded.scenario,
      seed: decoded.seed,
      tick: decoded.tick,
      events: decoded.events,
      packed: decoded.snapshot.packed,
    }).toEqual({
      engineVersion: '0.3.2',
      scenario: '/valley-watch.json',
      seed: '1',
      tick: 3630,
      events: sampleEvents,
      packed: packed.packed,
    });
    expect(unpackSnapshot(decoded.snapshot)).toEqual(raw);
  });

  test('rejects invalid magic, truncated buffers, and unsupported versions', () => {
    expect(() => decodeCheckpoint(new Uint8Array([1, 2, 3]))).toThrow('truncated header');
    expect(() => decodeCheckpoint(new Uint8Array([0, 0, 0, 0, 2, 0, 0, 0, 123, 125]))).toThrow('bad magic');
    const badLen = new Uint8Array([0x53, 0x4b, 0x43, 0x50, 0xff, 0x00, 0x00, 0x00]);
    expect(() => decodeCheckpoint(badLen)).toThrow('header length out of range');
    const badVersionHeader = new TextEncoder().encode(JSON.stringify({ version: 99 }));
    const badVersion = new Uint8Array(8 + badVersionHeader.length + 4);
    badVersion.set([0x53, 0x4b, 0x43, 0x50], 0);
    badVersion.set(headerLenBytes(badVersionHeader.length), 4);
    badVersion.set(badVersionHeader, 8);
    expect(() => decodeCheckpoint(badVersion)).toThrow('unsupported tour checkpoint version');
  });

  test('baked web/tour/step-*.bin checkpoints decode cleanly and match STEPS', () => {
    const dir = fileURLToPath(new URL('../../tour', import.meta.url));
    for (let i = 0; i < STEPS.length; i++) {
      const file = join(dir, `step-${i + 1}.bin`);
      expect(existsSync(file), file).toBe(true);
      const cp = decodeCheckpoint(readFileSync(file));
      expect([cp.scenario, cp.seed, cp.tick]).toEqual([STEPS[i].scenario, String(STEPS[i].seed), Math.round(STEPS[i].start * 10)]);
      expect(unpackSnapshot(cp.snapshot).byteLength).toBeGreaterThan(0);
    }
  });
});

function headerLenBytes(len: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, len, true);
  return b;
}
