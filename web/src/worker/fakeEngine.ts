import type { SimEvent } from '../transport/types';
import type { Engine } from './timeline';

interface FakeState {
  tick: number;
  /** Every input applied, as `tick:json`, in order: the state a future depends on. */
  applied: string[];
  pending: { tick: number; json: string; exercise?: boolean }[];
}

/**
 * A deterministic stand-in for `WasmSim` in the timeline's tests. Its state is the tick and the
 * inputs applied so far; every seventh tick it logs an event whose track depends on those inputs,
 * so a timeline that replays the wrong inputs logs different events. It counts the ticks it steps.
 */
export class FakeEngine implements Engine {
  private s: FakeState = { tick: 0, applied: [], pending: [] };
  private events: SimEvent[] = [];
  /** Ticks stepped since construction. */
  steps = 0;

  constructor(readonly duration = 100_000) {}

  tick(): bigint {
    return BigInt(this.s.tick);
  }

  step(): void {
    const t = ++this.s.tick;
    this.steps++;
    for (const p of this.s.pending.filter((q) => q.tick === t)) {
      this.s.applied.push(`${t}:${p.json}`);
      if (!p.exercise) this.events.push({ tick: t, kind: { OperatorInput: JSON.parse(p.json) } });
    }
    this.s.pending = this.s.pending.filter((q) => q.tick !== t);
    if (t % 7 === 0) this.events.push({ tick: t, kind: { TrackConfirmed: { track: { origin: this.s.applied.length, seq: t }, number: t } } });
  }

  snapshot(): Uint8Array {
    return new TextEncoder().encode(JSON.stringify(this.s));
  }

  loadSnapshot(bytes: Uint8Array): void {
    this.s = JSON.parse(new TextDecoder().decode(bytes)) as FakeState;
    this.events = [];
  }

  clearPendingInputs(): void {
    this.s.pending = [];
  }

  scheduleInput(tick: bigint, inputJson: string): void {
    if (Number(tick) <= this.s.tick) throw new Error(`input for tick ${tick} is in the past`);
    this.s.pending.push({ tick: Number(tick), json: inputJson });
  }

  checkInput(inputJson: string): void {
    if (inputJson.includes('"radius":0')) throw new Error('SetPatrolArea.radius must be positive');
    if (this.s.tick >= this.duration) throw new Error('the run has ended');
  }

  applyInput(inputJson: string): bigint {
    this.checkInput(inputJson);
    this.s.pending.push({ tick: this.s.tick + 1, json: inputJson });
    return BigInt(this.s.tick + 1);
  }

  checkExercise(json: string): void {
    if (json.includes('"power_w":0')) throw new Error('power must be positive');
    if (this.s.tick >= this.duration) throw new Error('the run has ended');
  }

  checkExerciseAfterBranch(json: string): void { this.checkExercise(json); }

  inject(json: string): bigint {
    this.checkExercise(json);
    this.scheduleExercise(BigInt(this.s.tick + 1), json);
    return BigInt(this.s.tick + 1);
  }

  scheduleExercise(tick: bigint, json: string): void {
    this.s.pending.push({ tick: Number(tick), json, exercise: true });
  }

  drainEventsJson(): string {
    const out = JSON.stringify(this.events);
    this.events = [];
    return out;
  }

  /** The whole state, for comparing two runs. */
  digest(): string {
    return JSON.stringify(this.s);
  }
}

/** Fixed-size snapshots with repeated storage, to exercise packing through the real timeline. */
export class PaddedEngine extends FakeEngine {
  snapshot(): Uint8Array {
    const state = super.snapshot();
    if (state.length > 4092) throw new Error('test snapshot too large');
    const bytes = new Uint8Array(4096);
    new DataView(bytes.buffer).setUint32(0, state.length, true);
    bytes.set(state, 4);
    return bytes;
  }

  loadSnapshot(bytes: Uint8Array): void {
    const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true);
    super.loadSnapshot(bytes.subarray(4, 4 + size));
  }
}
