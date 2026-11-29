import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { STEPS } from '../guide/steps';
import { stepUrl } from '../guide/url';
import { replayInputs } from '../startParams';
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
      // The builder packs with its own copy of this codec (`tools/tour/build-checkpoints.mjs`). The page's codec, unpacking
      // the committed file and packing it again, gives the file's bytes: a copy that had drifted would not.
      expect([cp.snapshot.packed, Buffer.from(packSnapshot(unpackSnapshot(cp.snapshot)).bytes).equals(Buffer.from(cp.snapshot.bytes))], file).toEqual([true, true]);
      // The worker takes a checkpoint only when its input log is the page's, compared as text (`sim.worker.ts`): the
      // file's is held here to what the step's own address gives the worker (`stepUrl`, read back by `replayInputs`).
      const asked = replayInputs(stepUrl(i + 1, { pathname: '/', search: '' }).slice(1));
      expect(JSON.stringify(cp.inputs ?? []), file).toBe(JSON.stringify(asked));
      expect(asked.length, file).toBe(STEPS[i].inputs?.length ?? 0);
    }
  });

  // The builder keeps its own copy of each step's scene, as a script outside the web package must: this is what holds
  // the copy to the steps. It was written when step 1 stood on seed 1 from 363 s, the step moved to seed 7 from 434 s,
  // and nothing said so: the page fetched a checkpoint of another run, refused it, and simulated the scene as before.
  test('the builder’s table (tools/tour/build-checkpoints.mjs, TOUR_STEPS) is the steps’ own: each step’s scenario, seed, start and whether it carries an input log, row for row', () => {
    const builder = readFileSync(fileURLToPath(new URL('../../../tools/tour/build-checkpoints.mjs', import.meta.url)), 'utf8');
    const table = /const TOUR_STEPS = \[\n([\s\S]*?)\n\];/.exec(builder);
    expect(table).not.toBeNull();
    const rows = table![1].split('\n').map((line) => /^ {2}\{ step: (\d+), scenario: '([^']+)', seed: (\d+)n, start: ([\d.]+), inputs: (\[\]|STRANDED_INPUTS) \},$/.exec(line));
    // Every line of the table is a row this reads whole: a row written another way fails here and is not passed over.
    expect(rows.map((r) => r !== null)).toEqual(STEPS.map(() => true));
    expect(rows.map((r) => [Number(r![1]), r![2], Number(r![3]), Number(r![4]), r![5] !== '[]'])).toEqual(STEPS.map((s, i) => [i + 1, s.scenario, s.seed, s.start, s.inputs !== undefined]));
    // The one input log the table names is the file step 5's is held to (`steps.test.ts`), read from where the steps' is.
    expect(builder).toContain("const STRANDED_INPUTS = JSON.parse(readFileSync(join(ROOT, 'scenarios/inputs/stranded-order.json'), 'utf8'));");
    expect(STEPS.map((s) => s.inputs !== undefined)).toEqual([false, false, false, false, true]);
  });
});

function headerLenBytes(len: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, len, true);
  return b;
}
