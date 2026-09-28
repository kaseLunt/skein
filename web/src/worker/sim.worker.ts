import init, { WasmSim } from '../wasm/pkg/skein_wasm';
import { decodeDroneInfo, decodeDroneView, decodeViewConfig } from '../transport/decode';
import { type Frame, strideMismatches } from '../transport/frame';
import type { DroneViewResult, LoadStage, SessionInfo } from '../transport/types';
import { loadScenario, withFileUrl } from './load';
import { Pacer } from './pacer';
import type { FromWorker, ToWorker } from './protocol';
import { LOOP_MS, SLICE_MS, Timeline, type TimelineOut } from './timeline';

interface WorkerScope {
  postMessage(msg: FromWorker, transfer?: Transferable[]): void;
  addEventListener(type: 'message', cb: (e: MessageEvent<ToWorker>) => void): void;
  location: { href: string };
}

const scope = self as unknown as WorkerScope;
const TICK_HZ = 10;
const MAX_TICKS_PER_LOOP = 64;

let sim: WasmSim | null = null;
let timeline: Timeline | null = null;
/** Messages that wait while a seek settles, in the order they came. */
const held: ToWorker[] = [];
const pacer = new Pacer(performance.now());
let looping = false;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const post = (msg: FromWorker, transfer: Transferable[] = []) => scope.postMessage(msg, transfer);

function postFrame(stepMs: number, ticksStepped: number, preview: boolean): void {
  const s = sim!;
  const t = timeline!;
  const frame: Frame = {
    tick: t.tick,
    drones: s.drones(),
    vehicles: s.vehicles(),
    fleet: s.fleetPicture(),
    tracks: s.operatorTracks(),
    links: s.custodyLinks(),
    events: t.takeEvents(),
    stats: { stepMs, ticksStepped, droneMessages: s.droneMessagesSent(), preview },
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

const out: TimelineOut = {
  frame: postFrame,
  seeked: (ids) => {
    for (const requestId of ids) post({ type: 'seeked', requestId });
  },
  reset: (events, tick) => post({ type: 'eventsReset', events, tick }),
};

/** A seek settles slice by slice, each a task of its own, so messages in between are read. */
const pump = new MessageChannel();
let pumping = false;
pump.port1.onmessage = () => {
  pumping = false;
  slice();
};
/** A seek owing only its landing frame has no tick left to step: it waits for the frame gate on a timer. */
let waiting = false;

function slice(): void {
  const t = timeline;
  if (!t?.settling) return;
  try {
    t.work(performance.now() + SLICE_MS);
  } catch (e) {
    post({ type: 'error', message: message(e) });
    return;
  }
  afterSeek();
}

/** Keep a seek settling; once it has landed, resume playback from here and read what waited. */
function afterSeek(): void {
  const t = timeline;
  if (t?.settling) {
    const landsAt = t.landsAt;
    if (landsAt === null) {
      if (!pumping) {
        pumping = true;
        pump.port2.postMessage(null);
      }
    } else if (!waiting) {
      waiting = true;
      setTimeout(
        () => {
          waiting = false;
          slice();
        },
        Math.max(0, landsAt - performance.now()),
      );
    }
    return;
  }
  pacer.rebase(performance.now());
  while (held.length > 0 && !timeline?.settling) handle(held.shift()!);
}

function loop(): void {
  setTimeout(loop, LOOP_MS);
  const t = timeline;
  // A seek on its way has the engine.
  if (!t || t.settling) return;
  const n = pacer.due(performance.now(), MAX_TICKS_PER_LOOP);
  if (n === 0) return;
  try {
    const t0 = performance.now();
    // At the end the guard stops stepping but keeps the rate, so seeking back resumes playback.
    const stepped = t.advance(n);
    const ms = performance.now() - t0;
    if (stepped > 0) postFrame(ms / stepped, stepped, false);
  } catch (e) {
    // A WASM trap: stop stepping and show the error instead of a frozen scene.
    pacer.setRate(0, performance.now());
    post({ type: 'error', message: message(e) });
  }
}

async function start(msg: Extract<ToWorker, { type: 'start' }>): Promise<void> {
  const stage = (s: LoadStage) => post({ type: 'progress', requestId: msg.requestId, stage: s });
  try {
    stage('engine');
    await init();
    const frameStrides = JSON.parse(WasmSim.frameStrides()) as Record<string, number>;
    const mismatches = strideMismatches(frameStrides);
    if (mismatches.length > 0) {
      throw new Error(`the engine and the web app disagree on the frame layout (${mismatches.join('; ')}); rebuild the WASM package`);
    }
    stage('files');
    const loaded = await loadScenario(fetch, msg.scenarioUrl, scope.location.href);
    stage('simulation');
    sim?.free();
    let s: WasmSim;
    try {
      s = new WasmSim(loaded.scenarioJson, loaded.headerJson, loaded.heights, loaded.roadsJson, msg.seed);
    } catch (e) {
      throw new Error(withFileUrl(message(e), loaded.urls), { cause: e });
    }
    sim = s;
    const duration = Number(s.durationTicks());
    timeline = new Timeline(s, duration, out, () => performance.now());
    const heights = new Uint16Array(loaded.heights.slice().buffer);
    const session: SessionInfo = {
      // The search grid and sensor limits as the engine resolved them.
      ...decodeViewConfig(JSON.parse(s.viewConfigJson())),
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
    postFrame(0, 0, false);
    if (!looping) {
      looping = true;
      loop();
    }
  } catch (e) {
    post({ type: 'error', requestId: msg.requestId, message: message(e) });
  }
}

function seek(msg: Extract<ToWorker, { type: 'seek' }>): void {
  const t = timeline;
  if (!t) {
    post({ type: 'error', requestId: msg.requestId, message: 'no simulation is loaded' });
    return;
  }
  try {
    t.seek(msg.tick, msg.requestId);
  } catch (e) {
    post({ type: 'error', requestId: msg.requestId, message: message(e) });
  }
  afterSeek();
}

function input(msg: Extract<ToWorker, { type: 'input' }>): void {
  const t = timeline;
  if (!t) {
    post({ type: 'error', requestId: msg.requestId, message: 'no simulation is loaded' });
    return;
  }
  try {
    const tick = t.input(msg.input);
    post({ type: 'inputScheduled', requestId: msg.requestId, tick });
  } catch (e) {
    post({ type: 'error', requestId: msg.requestId, message: message(e) });
  }
}

function query(msg: Extract<ToWorker, { type: 'query' }>): void {
  const s = sim;
  if (!s) {
    post({ type: 'error', requestId: msg.requestId, message: 'no simulation is loaded' });
    return;
  }
  try {
    let result: unknown;
    if (msg.kind === 'digest') {
      result = s.digestHex();
    } else if (msg.kind === 'drone') {
      const json = s.droneInfoJson(msg.id);
      result = json ? decodeDroneInfo(JSON.parse(json)) : null;
    } else {
      const json = s.droneViewJson(msg.id);
      const view: DroneViewResult | null = json
        ? { view: decodeDroneView(JSON.parse(json)), coverage: s.droneCoverage(msg.id) }
        : null;
      result = view;
    }
    post({ type: 'queryResult', requestId: msg.requestId, result });
  } catch (e) {
    post({ type: 'error', requestId: msg.requestId, message: message(e) });
  }
}

function handle(msg: ToWorker): void {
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
      // After any frame the seek owes: the answer never goes ahead of the frame that shows its state.
      if (timeline) timeline.whenShown(() => query(msg));
      else query(msg);
      break;
  }
}

scope.addEventListener('message', (e) => {
  const msg = e.data;
  // While a seek settles, what depends on where it lands waits, in order: an input, a new start.
  // A seek with nothing waiting before it takes over, and the rate goes through. A query goes
  // through, answered once the frame the seek owes, if any, has posted (`whenShown`). It answers for
  // the tick the engine stands at, on the run the latest frame shows, at or past that frame's tick.
  // So an answer is never drawn with a frame older than its tick: the view draws it only with a
  // frame at or after that tick (`answersFor`), and the next preview or the landing frame drops it.
  const waits = timeline?.settling && (msg.type === 'input' || msg.type === 'start' || (msg.type === 'seek' && held.length > 0));
  if (waits) held.push(msg);
  else handle(msg);
});
