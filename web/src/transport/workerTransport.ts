import type { FromWorker, ToWorker } from '../worker/protocol';
import type { Frame } from './frame';
import type { ExerciseInput, LoadStage, OperatorInput, QueryKind, QueryResults, RecordedInput, SessionInfo, SimEvent, SimTransport } from './types';
import type { WorkerOptions } from './workerOptions';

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
  private noticeListeners = new Set<(message: string) => void>();

  /** `options` go to the worker with each start: by default the look-ahead is on and the device sets the budget. */
  constructor(
    private readonly worker: WorkerLike,
    private readonly options: WorkerOptions = { lookAhead: true, snapshotBudgetBytes: null },
  ) {
    worker.addEventListener('message', (e) => this.handle(e.data));
    // An uncaught exception or WASM trap in the worker, or a worker script that failed to load.
    worker.addEventListener('error', (e) => this.fail(e.message || 'the simulation worker stopped unexpectedly'));
  }

  static create(options?: WorkerOptions): WorkerTransport {
    const worker = new Worker(new URL('../worker/sim.worker.ts', import.meta.url), { type: 'module' });
    return new WorkerTransport(worker as unknown as WorkerLike, options);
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
      case 'notice':
        for (const cb of this.noticeListeners) cb(msg.message);
        break;
    }
  }

  start(scenarioUrl: string, seed: bigint, onStage?: (stage: LoadStage) => void, inputs?: RecordedInput[], checkpointUrl?: string): Promise<SessionInfo> {
    return this.request((requestId) => {
      if (onStage) this.stageListeners.set(requestId, onStage);
      return {
        type: 'start',
        scenarioUrl,
        seed,
        requestId,
        options: this.options,
        ...(inputs ? { inputs } : {}),
        ...(checkpointUrl ? { checkpointUrl } : {}),
      };
    });
  }

  send(input: OperatorInput): Promise<number> {
    return this.request((requestId) => ({ type: 'input', input, requestId }));
  }

  inject(exercise: ExerciseInput): Promise<number> {
    return this.request((requestId) => ({ type: 'exercise', exercise, requestId }));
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

  onNotice(cb: (message: string) => void): () => void {
    this.noticeListeners.add(cb);
    return () => {
      this.noticeListeners.delete(cb);
    };
  }

  /** Whether the page is hidden: the worker's look-ahead waits while it is, so a hidden tab takes no core. */
  setHidden(hidden: boolean): void {
    this.worker.postMessage({ type: 'hidden', hidden });
  }

  query<K extends QueryKind>(kind: K, id: number): Promise<QueryResults[K]> {
    return this.request((requestId) => ({ type: 'query', kind, id, requestId }));
  }

  /**
   * Sent at once: the worker shows the snapshot it starts from and settles on the target, and a
   * seek sent while another settles takes it over; both resolve when it lands.
   */
  seek(tick: number): Promise<void> {
    return this.request<void>((requestId) => ({ type: 'seek', tick, requestId }));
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
