import { expect, test } from 'vitest';
import type { FromWorker, ToWorker } from '../worker/protocol';
import type { Frame } from './frame';
import type { SessionInfo, SimEvent } from './types';
import { WorkerTransport, type WorkerLike } from './workerTransport';

class FakeWorker implements WorkerLike {
  sent: ToWorker[] = [];
  private listener?: (e: MessageEvent<FromWorker>) => void;
  private errorListener?: (e: ErrorEvent) => void;
  postMessage(msg: ToWorker): void {
    this.sent.push(msg);
  }
  addEventListener(type: 'message', cb: (e: MessageEvent<FromWorker>) => void): void;
  addEventListener(type: 'error', cb: (e: ErrorEvent) => void): void;
  addEventListener(type: 'message' | 'error', cb: ((e: MessageEvent<FromWorker>) => void) | ((e: ErrorEvent) => void)): void {
    if (type === 'message') this.listener = cb as (e: MessageEvent<FromWorker>) => void;
    else this.errorListener = cb as (e: ErrorEvent) => void;
  }
  terminate(): void {}
  emit(msg: FromWorker): void {
    this.listener?.({ data: msg } as MessageEvent<FromWorker>);
  }
  /** The worker's own `error` event: an uncaught exception, a WASM trap or a failed load. */
  crash(message?: string): void {
    this.errorListener?.({ message } as ErrorEvent);
  }
  seeks(): Extract<ToWorker, { type: 'seek' }>[] {
    return this.sent.filter((m): m is Extract<ToWorker, { type: 'seek' }> => m.type === 'seek');
  }
}

test('sends every seek at once, and each resolves when the worker says it landed', async () => {
  const w = new FakeWorker();
  const t = new WorkerTransport(w);
  let landed = 0;
  const seeks = [t.seek(100), t.seek(200), t.seek(300)].map((p) => p.then(() => landed++));
  // The worker settles on the last and answers for all three (`Timeline.seek`).
  expect(w.seeks().map((m) => m.tick)).toEqual([100, 200, 300]);
  await Promise.resolve();
  expect(landed).toBe(0);
  for (const m of w.seeks()) w.emit({ type: 'seeked', requestId: m.requestId });
  await Promise.all(seeks);
  expect(landed).toBe(3);
});

test('rejects a request when the worker reports its error', async () => {
  const w = new FakeWorker();
  const t = new WorkerTransport(w);
  const started = t.start('/missing.json', 1n);
  const msg = w.sent[0] as Extract<ToWorker, { type: 'start' }>;
  w.emit({ type: 'error', requestId: msg.requestId, message: 'could not load scenario' });
  await expect(started).rejects.toThrow('could not load scenario');
});

test('delivers frames and unsolicited errors to listeners until unsubscribed', () => {
  const w = new FakeWorker();
  const t = new WorkerTransport(w);
  const frames: number[] = [];
  const errors: string[] = [];
  const off = t.onFrame((f) => frames.push(f.tick));
  t.onError((m) => errors.push(m));
  const frame = { tick: 5 } as Frame;
  w.emit({ type: 'frame', frame });
  off();
  w.emit({ type: 'frame', frame });
  w.emit({ type: 'error', message: 'boom' });
  expect(frames).toEqual([5]);
  expect(errors).toEqual(['boom']);
});

test('an input resolves to its scheduled tick, or rejects when the engine refuses it', async () => {
  const w = new FakeWorker();
  const t = new WorkerTransport(w);
  const ok = t.send({ SetTrackPriority: { track: { origin: 3, seq: 1 }, high: true } });
  const bad = t.send({ AddWatchArea: { name: 'x', priority: 2, polygon: [] } });
  const [first, second] = w.sent as Extract<ToWorker, { type: 'input' }>[];
  w.emit({ type: 'inputScheduled', requestId: first.requestId, tick: 42 });
  w.emit({ type: 'error', requestId: second.requestId, message: 'AddWatchArea.polygon needs at least 3 vertices' });
  await expect(ok).resolves.toBe(42);
  await expect(bad).rejects.toThrow('AddWatchArea.polygon');
});

test('delivers the event log a branch leaves, and the branch tick, to reset listeners until unsubscribed', () => {
  const w = new FakeWorker();
  const t = new WorkerTransport(w);
  const resets: [SimEvent[], number][] = [];
  const off = t.onEventsReset((events, tick) => resets.push([events, tick]));
  const kept: SimEvent[] = [{ tick: 5, kind: { TrackConfirmed: { track: { origin: 1, seq: 0 }, number: 1 } } }];
  w.emit({ type: 'eventsReset', events: kept, tick: 1000 });
  off();
  w.emit({ type: 'eventsReset', events: [], tick: 0 });
  expect(resets).toEqual([[kept, 1000]]);
});

test("reports the start's progress, stage by stage, to the caller's callback until it settles", async () => {
  const w = new FakeWorker();
  const t = new WorkerTransport(w);
  const stages: string[] = [];
  const started = t.start('/valley-watch.json', 1n, (stage) => stages.push(stage));
  const msg = w.sent[0] as Extract<ToWorker, { type: 'start' }>;
  w.emit({ type: 'progress', requestId: msg.requestId, stage: 'engine' });
  w.emit({ type: 'progress', requestId: msg.requestId, stage: 'files' });
  w.emit({ type: 'progress', requestId: msg.requestId + 1, stage: 'simulation' });
  w.emit({ type: 'progress', requestId: msg.requestId, stage: 'simulation' });
  w.emit({ type: 'started', requestId: msg.requestId, session: {} as SessionInfo });
  await started;
  w.emit({ type: 'progress', requestId: msg.requestId, stage: 'files' });
  expect(stages).toEqual(['engine', 'files', 'simulation']);
});

test('forwards the worker error event to error listeners', () => {
  const w = new FakeWorker();
  const t = new WorkerTransport(w);
  const errors: string[] = [];
  t.onError((m) => errors.push(m));
  w.crash('Uncaught RuntimeError: unreachable');
  // A module that fails to load raises an error event without a message.
  w.crash();
  expect(errors).toEqual(['Uncaught RuntimeError: unreachable', 'the simulation worker stopped unexpectedly']);
});

test('delivers a notice, such as a look-ahead that stopped, to notice listeners and never as an error', () => {
  const w = new FakeWorker();
  const t = new WorkerTransport(w);
  const notices: string[] = [];
  const errors: string[] = [];
  const off = t.onNotice((m) => notices.push(m));
  t.onError((m) => errors.push(m));
  w.emit({ type: 'notice', message: 'the look-ahead stopped' });
  off();
  w.emit({ type: 'notice', message: 'again' });
  expect(notices).toEqual(['the look-ahead stopped']);
  expect(errors).toEqual([]);
});

test("sends each start with the page's options for the worker, and tells the worker when the page is hidden", () => {
  const w = new FakeWorker();
  const t = new WorkerTransport(w, { lookAhead: false, snapshotBudgetBytes: 16 * 2 ** 20 });
  void t.start('/valley-watch.json', 1n);
  t.setHidden(true);
  t.setHidden(false);
  expect(w.sent[0]).toMatchObject({ type: 'start', options: { lookAhead: false, snapshotBudgetBytes: 16 * 2 ** 20 } });
  expect(w.sent.slice(1)).toEqual([
    { type: 'hidden', hidden: true },
    { type: 'hidden', hidden: false },
  ]);
  // Without options, the look-ahead is on and the device sets the budget.
  const d = new FakeWorker();
  void new WorkerTransport(d).start('/valley-watch.json', 1n);
  expect(d.sent[0]).toMatchObject({ options: { lookAhead: true, snapshotBudgetBytes: null } });
});
