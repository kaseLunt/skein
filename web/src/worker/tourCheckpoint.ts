import { decodeEvents } from '../transport/decode';
import type { RecordedInput, SimEvent } from '../transport/types';
import type { RetainedSnapshot } from './snapshotCodec';

const MAGIC = new Uint8Array([0x53, 0x4b, 0x43, 0x50]); // 'SKCP'
const FORMAT_VERSION = 1;

export interface TourCheckpointMeta {
  readonly engineVersion: string;
  readonly scenario: string;
  readonly seed: string;
  readonly tick: number;
  readonly events: SimEvent[];
  readonly inputs?: readonly RecordedInput[];
}

export interface TourCheckpoint extends TourCheckpointMeta {
  readonly snapshot: RetainedSnapshot;
}

interface RawHeader {
  version: number;
  engineVersion: string;
  scenario: string;
  seed: string;
  tick: number;
  packed: boolean;
  events: unknown;
  inputs?: unknown;
}

/**
 * Encode a pre-simulated tour step checkpoint into a compact binary container:
 *   [0..4]   ASCII magic 'SKCP'
 *   [4..8]   little-endian u32 header byte length
 *   [8..8+N] UTF-8 JSON header (version, engineVersion, scenario, seed, tick, packed, events, inputs)
 *   [8+N..]  retained snapshot payload bytes (packed or raw, decoded via `unpackSnapshot`)
 */
export function encodeCheckpoint(meta: TourCheckpointMeta, snapshot: RetainedSnapshot): Uint8Array {
  const header: RawHeader = {
    version: FORMAT_VERSION,
    engineVersion: meta.engineVersion,
    scenario: meta.scenario,
    seed: meta.seed,
    tick: meta.tick,
    packed: snapshot.packed,
    events: meta.events,
    ...(meta.inputs && meta.inputs.length > 0 ? { inputs: meta.inputs } : {}),
  };
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(8 + headerBytes.byteLength + snapshot.bytes.byteLength);
  out.set(MAGIC, 0);
  new DataView(out.buffer, out.byteOffset, out.byteLength).setUint32(4, headerBytes.byteLength, true);
  out.set(headerBytes, 8);
  out.set(snapshot.bytes, 8 + headerBytes.byteLength);
  return out;
}

/** Decode and validate a tour checkpoint container produced by `encodeCheckpoint`. */
export function decodeCheckpoint(input: ArrayBuffer | Uint8Array): TourCheckpoint {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength < 8) throw new Error('invalid tour checkpoint: truncated header');
  for (let i = 0; i < 4; i++) {
    if (bytes[i] !== MAGIC[i]) throw new Error('invalid tour checkpoint: bad magic');
  }
  const headerLen = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
  const payloadStart = 8 + headerLen;
  if (headerLen === 0 || payloadStart > bytes.byteLength) {
    throw new Error('invalid tour checkpoint: header length out of range');
  }
  const raw = JSON.parse(new TextDecoder().decode(bytes.subarray(8, payloadStart))) as Partial<RawHeader>;
  if (raw.version !== FORMAT_VERSION) throw new Error(`unsupported tour checkpoint version: ${String(raw.version)}`);
  if (
    typeof raw.engineVersion !== 'string' ||
    typeof raw.scenario !== 'string' ||
    typeof raw.seed !== 'string' ||
    typeof raw.tick !== 'number' ||
    !Number.isSafeInteger(raw.tick) ||
    raw.tick <= 0 ||
    typeof raw.packed !== 'boolean'
  ) {
    throw new Error('invalid tour checkpoint: malformed metadata');
  }
  const events = decodeEvents(raw.events);
  const payload = bytes.slice(payloadStart);
  if (payload.byteLength === 0) throw new Error('invalid tour checkpoint: empty snapshot');
  const inputs = Array.isArray(raw.inputs) ? (raw.inputs as RecordedInput[]) : undefined;
  return {
    engineVersion: raw.engineVersion,
    scenario: raw.scenario,
    seed: raw.seed,
    tick: raw.tick,
    events,
    ...(inputs && inputs.length > 0 ? { inputs } : {}),
    snapshot: { bytes: payload, packed: raw.packed },
  };
}
