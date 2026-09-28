import type { FromWorker, ToWorker } from '../worker/protocol';
import type { Frame } from './frame';
import type { LoadStage, OperatorInput, QueryKind, QueryResults, SessionInfo, SimEvent, SimTransport } from './types';

export interface WorkerLike {
  postMessage(msg: ToWorker): void;
  addEventListener(type: 'message', cb: (e: MessageEvent<FromWorker>) => void): void;
  addEventListener(type: 'error', cb: (e: ErrorEvent) => void): void;
  terminate(): void;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

/** `SimTransport` over a Web Worker running the WASM engine. */
export class WorkerTransport implements SimTransport {
  private nextId = 1;
  private pending = new Map<number, Pending>();
  /** Each start in flight's stage listener, by request, until the start settles. */
  private stageListeners = new Map<number, (stage: LoadStage) => void>();
  private frameListeners = new Set<(frame: Frame) => void>();
  private resetListeners = new Set<(events: SimEvent[], tick: number) => void>();
  private errorListeners = new Set<(message: string) => void>();
  private seekInFlight: Promise<void> | null = null;
  private queuedSeek: { tick: number; waiters: Array<() => void> } | null = null;

  constructor(private readonly worker: WorkerLike) {
    worker.addEventListener('message', (e) => this.handle(e.data));
    // An uncaught exception or WASM trap in the worker, or a worker script that failed to load.
    worker.addEventListener('error', (e) => this.fail(e.message || 'the simulation worker stopped unexpectedly'));
  }

  static create(): WorkerTransport {
    const worker = new Worker(new URL('../worker/sim.worker.ts', import.meta.url), { type: 'module' });
    return new WorkerTransport(worker as unknown as WorkerLike);
  }

  private request<T>(build: (requestId: number) => ToWorker): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.worker.postMessage(build(id));
    });
  }

  private settle(requestId: number, value: unknown): void {
    this.stageListeners.delete(requestId);
    const p = this.pending.get(requestId);
    if (p) {
      this.pending.delete(requestId);
      p.resolve(value);
    }
  }

  private fail(message: string): void {
    for (const cb of this.errorListeners) cb(message);
  }

  private handle(msg: FromWorker): void {
    switch (msg.type) {
      case 'frame':
        for (const cb of this.frameListeners) cb(msg.frame);
        break;
      case 'progress':
        this.stageListeners.get(msg.requestId)?.(msg.stage);
        break;
      case 'started':
        this.settle(msg.requestId, msg.session);
        break;
      case 'seeked':
        this.settle(msg.requestId, undefined);
        break;
      case 'inputScheduled':
        this.settle(msg.requestId, msg.tick);
        break;
      case 'eventsReset':
        for (const cb of this.resetListeners) cb(msg.events, msg.tick);
        break;
      case 'queryResult':
        this.settle(msg.requestId, msg.result);
        break;
      case 'error': {
        const p = msg.requestId === undefined ? undefined : this.pending.get(msg.requestId);
        if (p && msg.requestId !== undefined) {
          this.pending.delete(msg.requestId);
          this.stageListeners.delete(msg.requestId);
          p.reject(new Error(msg.message));
        } else {
          this.fail(msg.message);
        }
        break;
      }
    }
  }

  start(scenarioUrl: string, seed: bigint, onStage?: (stage: LoadStage) => void): Promise<SessionInfo> {
    return this.request((requestId) => {
      if (onStage) this.stageListeners.set(requestId, onStage);
      return { type: 'start', scenarioUrl, seed, requestId };
    });
  }

  send(input: OperatorInput): Promise<number> {
    return this.request((requestId) => ({ type: 'input', input, requestId }));
  }

  onFrame(cb: (frame: Frame) => void): () => void {
    this.frameListeners.add(cb);
    return () => {
      this.frameListeners.delete(cb);
    };
  }

  onEventsReset(cb: (events: SimEvent[], tick: number) => void): () => void {
    this.resetListeners.add(cb);
    return () => {
      this.resetListeners.delete(cb);
    };
  }

  onError(cb: (message: string) => void): () => void {
    this.errorListeners.add(cb);
    return () => {
      this.errorListeners.delete(cb);
    };
  }

  query<K extends QueryKind>(kind: K, id: number): Promise<QueryResults[K]> {
    return this.request((requestId) => ({ type: 'query', kind, id, requestId }));
  }

  /** While a seek runs, later requests collapse into one seek to the most recent target. */
  seek(tick: number): Promise<void> {
    if (this.seekInFlight) {
      return new Promise<void>((resolve) => {
        if (this.queuedSeek) {
          this.queuedSeek.tick = tick;
          this.queuedSeek.waiters.push(resolve);
        } else {
          this.queuedSeek = { tick, waiters: [resolve] };
        }
      });
    }
    this.seekInFlight = this.request<void>((requestId) => ({ type: 'seek', tick, requestId })).finally(() => {
      this.seekInFlight = null;
      const queued = this.queuedSeek;
      this.queuedSeek = null;
      if (queued) void this.seek(queued.tick).then(() => queued.waiters.forEach((w) => w()));
    });
    return this.seekInFlight;
  }

  setRate(ticksPerSecond: number): void {
    this.worker.postMessage({ type: 'rate', ticksPerSecond });
  }

  dispose(): void {
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(new Error('transport disposed'));
    this.pending.clear();
    this.stageListeners.clear();
  }
}
