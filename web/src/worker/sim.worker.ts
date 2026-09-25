import init, { WasmSim } from '../wasm/pkg/skein_wasm';
import { type Frame, strideMismatches } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { loadScenario, withFileUrl } from './load';
import { Pacer } from './pacer';
import type { FromWorker, ToWorker } from './protocol';
import { InputLog, SNAPSHOT_INTERVAL, clampTick, planSeek } from './session';

interface WorkerScope {
  postMessage(msg: FromWorker, transfer?: Transferable[]): void;
  addEventListener(type: 'message', cb: (e: MessageEvent<ToWorker>) => void): void;
  location: { href: string };
}

const scope = self as unknown as WorkerScope;
const TICK_HZ = 10;
const MAX_TICKS_PER_LOOP = 64;
// Controller ruling R5: 17ms (not the plan's 16ms) so the worker posts at most ~59 frames/s,
// keeping within spec §4.3's "at most 60 frames per second".
const LOOP_MS = 17;

let sim: WasmSim | null = null;
let duration = 0;
const snapshots = new Map<number, Uint8Array>();
const log = new InputLog();
const pacer = new Pacer(performance.now());
let looping = false;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const post = (msg: FromWorker, transfer: Transferable[] = []) => scope.postMessage(msg, transfer);

function postFrame(s: WasmSim, stepMs: number, ticksStepped: number): void {
  const frame: Frame = {
    tick: Number(s.tick()),
    drones: s.drones(),
    vehicles: s.vehicles(),
    fleet: s.fleetPicture(),
    tracks: s.operatorTracks(),
    links: s.custodyLinks(),
    stats: { stepMs, ticksStepped },
  };
  // wasm-bindgen copies each array into a fresh ArrayBuffer, so transferring is safe.
  const buffers = [
    frame.drones.buffer,
    frame.vehicles.buffer,
    frame.fleet.buffer,
    frame.tracks.buffer,
    frame.links.buffer,
  ] as ArrayBuffer[];
  post({ type: 'frame', frame }, buffers);
}

function stepOnce(s: WasmSim): void {
  s.step();
  const t = Number(s.tick());
  if (t % SNAPSHOT_INTERVAL === 0 && !snapshots.has(t)) snapshots.set(t, s.snapshot());
}

function loop(): void {
  setTimeout(loop, LOOP_MS);
  const s = sim;
  if (!s) return;
  const n = pacer.due(performance.now(), MAX_TICKS_PER_LOOP);
  if (n === 0) return;
  try {
    const t0 = performance.now();
    let stepped = 0;
    // At the end the guard stops stepping but keeps the rate, so seeking back resumes playback.
    while (stepped < n && Number(s.tick()) < duration) {
      stepOnce(s);
      stepped++;
    }
    const ms = performance.now() - t0;
    if (stepped > 0) postFrame(s, ms / stepped, stepped);
  } catch (e) {
    // A WASM trap: stop stepping and show the error instead of a frozen scene.
    pacer.setRate(0, performance.now());
    post({ type: 'error', message: message(e) });
  }
}

async function start(msg: Extract<ToWorker, { type: 'start' }>): Promise<void> {
  try {
    await init();
    const frameStrides = JSON.parse(WasmSim.frameStrides()) as Record<string, number>;
    const mismatches = strideMismatches(frameStrides);
    if (mismatches.length > 0) {
      throw new Error(`the engine and the web app disagree on the frame layout (${mismatches.join('; ')}); rebuild the WASM package`);
    }
    const loaded = await loadScenario(fetch, msg.scenarioUrl, scope.location.href);
    sim?.free();
    let s: WasmSim;
    try {
      s = new WasmSim(loaded.scenarioJson, loaded.headerJson, loaded.heights, loaded.roadsJson, msg.seed);
    } catch (e) {
      throw new Error(withFileUrl(message(e), loaded.urls), { cause: e });
    }
    sim = s;
    duration = Number(s.durationTicks());
    snapshots.clear();
    snapshots.set(0, s.snapshot());
    const heights = new Uint16Array(loaded.heights.slice().buffer);
    const session: SessionInfo = {
      scenario: loaded.scenario,
      engineVersion: WasmSim.engineVersion(),
      tickHz: TICK_HZ,
      durationTicks: duration,
      drones: s.droneCount(),
      vehicles: s.vehicleCount(),
      terrain: { header: loaded.header, heights },
      roads: loaded.roads,
      frameStrides,
    };
    pacer.setRate(0, performance.now());
    post({ type: 'started', requestId: msg.requestId, session }, [heights.buffer as ArrayBuffer]);
    postFrame(s, 0, 0);
    if (!looping) {
      looping = true;
      loop();
    }
  } catch (e) {
    post({ type: 'error', requestId: msg.requestId, message: message(e) });
  }
}

function seek(msg: Extract<ToWorker, { type: 'seek' }>): void {
  const s = sim;
  if (!s) {
    post({ type: 'error', requestId: msg.requestId, message: 'no simulation is loaded' });
    return;
  }
  try {
    const target = clampTick(msg.tick, duration);
    const base = planSeek(snapshots.keys(), target);
    s.loadSnapshot(snapshots.get(base)!);
    s.clearPendingInputs();
    for (const r of log.after(base)) s.scheduleInput(BigInt(r.tick), JSON.stringify(r.input));
    while (Number(s.tick()) < target) stepOnce(s);
    log.seeked();
    pacer.rebase(performance.now());
    postFrame(s, 0, 0);
    post({ type: 'seeked', requestId: msg.requestId });
  } catch (e) {
    post({ type: 'error', requestId: msg.requestId, message: message(e) });
  }
}

function input(msg: Extract<ToWorker, { type: 'input' }>): void {
  const s = sim;
  if (!s) return;
  try {
    const current = Number(s.tick());
    if (log.beginLiveInput(current)) {
      s.clearPendingInputs();
      for (const t of [...snapshots.keys()]) if (t > current) snapshots.delete(t);
    }
    const tick = Number(s.applyInput(JSON.stringify(msg.input)));
    log.push({ tick, input: msg.input });
  } catch (e) {
    post({ type: 'error', message: message(e) });
  }
}

function query(msg: Extract<ToWorker, { type: 'query' }>): void {
  if (msg.kind === 'digest') {
    if (sim) post({ type: 'queryResult', requestId: msg.requestId, result: sim.digestHex() });
    else post({ type: 'error', requestId: msg.requestId, message: 'no simulation is loaded' });
    return;
  }
  const json = sim?.droneInfoJson(msg.id);
  post({ type: 'queryResult', requestId: msg.requestId, result: json ? JSON.parse(json) : null });
}

scope.addEventListener('message', (e) => {
  const msg = e.data;
  switch (msg.type) {
    case 'start':
      void start(msg);
      break;
    case 'seek':
      seek(msg);
      break;
    case 'rate':
      pacer.setRate(msg.ticksPerSecond, performance.now());
      break;
    case 'input':
      input(msg);
      break;
    case 'query':
      query(msg);
      break;
  }
});
