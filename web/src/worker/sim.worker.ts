import init, { WasmSim } from '../wasm/pkg/skein_wasm';
import { decodeDroneInfo, decodeDroneView, decodeInterferenceTruth, decodeRadioPicture, decodeStationDrone, decodeViewConfig } from '../transport/decode';
import { type Frame, TRAIL_STRIDE, radioDue, strideMismatches, trailDue } from '../transport/frame';
import type { DroneViewResult, LoadStage, SessionInfo, WorkerResource } from '../transport/types';
import { LOOK_AHEAD_OFF_NOTICE, buildEngines, freeEngines } from './engines';
import { loadScenario, sessionTerrain, withFileUrl } from './load';
import { Pacer } from './pacer';
import type { FromWorker, ToWorker } from './protocol';
import { snapshotBudget } from './session';
import { LOOP_MS, SLICE_MS, Timeline, type TimelineOut, scheduleRecorded } from './timeline';
import { decodeCheckpoint } from './tourCheckpoint';

interface WorkerScope {
  postMessage(msg: FromWorker, transfer?: Transferable[]): void;
  addEventListener(type: 'message', cb: (e: MessageEvent<ToWorker>) => void): void;
  location: { href: string };
}

const scope = self as unknown as WorkerScope;
const TICK_HZ = 10;
const MAX_TICKS_PER_LOOP = 64;
/**
 * The look-ahead runs until this long after the loop began, ms; the rest of the loop is for
 * messages. So it keeps the worker busy about 12 ms in every 17 (`LOOP_MS`), about 70 % of a core.
 */
const LOOKAHEAD_MS = 12;

let sim: WasmSim | null = null;
/**
 * The look-ahead's engine (`Timeline`), when the page asked for one. One that failed is kept, off,
 * until the next start frees it (`freeEngines`).
 */
let ahead: WasmSim | null = null;
/** The WebAssembly memory the engines live in. */
let wasmMemory: WebAssembly.Memory | null = null;
let timeline: Timeline | null = null;
/** Whether the page is hidden: the look-ahead waits until it is shown again, so a hidden tab takes no core. */
let hidden = false;
/**
 * Set when playback's engine fails in the loop: the error is posted once, and the loop steps
 * nothing more, the look-ahead included, until a new start.
 */
let failed = false;
/** Messages that wait while a seek settles, in the order they came. */
const held: ToWorker[] = [];
const pacer = new Pacer(performance.now());
let looping = false;
/** The trail layer's newest-sample tick as last posted (−1: none since the start); see `trailDue`. */
let lastTrailTick = -1;
/** The tick of the radio picture last decoded and posted (null: none since the start); see `radioDue`. */
let radioTick: number | null = null;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const post = (msg: FromWorker, transfer: Transferable[] = []) => scope.postMessage(msg, transfer);

function postFrame(stepMs: number, ticksStepped: number, preview: boolean): void {
  // When the engine's state is read for this frame, on the clock the page shares: every frame the
  // worker posts takes it here, a seek's owed frame included, at the moment it posts.
  const at = performance.timeOrigin + performance.now();
  const s = sim!;
  const t = timeline!;
  // Logged first, so the horizon the frame carries covers every event it sends.
  const events = t.takeEvents();
  const trailTick = s.trailTick();
  const trailData = trailDue(lastTrailTick, trailTick, ticksStepped) ? s.trails() : null;
  if (trailData) lastTrailTick = trailTick;
  // Decoded and cloned only on the frames `radioDue` names; the page keeps it for the frames between (`carryRadio`).
  const radio = radioDue(radioTick, t.tick, ticksStepped, TICK_HZ) ? decodeRadioPicture(JSON.parse(s.radioPicture())) : null;
  if (radio) radioTick = radio.tick;
  const frame: Frame = {
    tick: t.tick,
    drones: s.drones(),
    vehicles: s.vehicles(),
    fleet: s.fleetPicture(),
    tracks: s.operatorTracks(),
    // The station's custody links (`Sim::custody_holders`): the drones it hears, by their last heartbeat (M2 §9).
    links: s.custodyLinks(),
    contact: s.contact(),
    radioLinks: s.radioLinks(),
    mesh: s.mesh(),
    ...(radio ? { radio } : {}),
    ...(trailData ? { trail: { tick: trailTick, rows: trailData.length / TRAIL_STRIDE, data: trailData } } : {}),
    events,
    stats: { stepMs, ticksStepped, droneMessages: s.droneMessagesSent(), preview, at, horizon: t.events.horizon },
  };
  // wasm-bindgen copies each array into a fresh ArrayBuffer, so transferring is safe.
  const buffers = [
    frame.drones.buffer,
    frame.vehicles.buffer,
    frame.fleet.buffer,
    frame.tracks.buffer,
    frame.links.buffer,
    frame.contact.buffer,
    frame.radioLinks.buffer,
    frame.mesh.buffer,
    ...(trailData ? [trailData.buffer] : []),
  ] as ArrayBuffer[];
  post({ type: 'frame', frame }, buffers);
}

const out: TimelineOut = {
  frame: postFrame,
  seeked: (ids) => {
    for (const requestId of ids) post({ type: 'seeked', requestId });
  },
  reset: (events, tick) => post({ type: 'eventsReset', events, tick }),
  lookAheadFailed: (reason) => lookAheadOff('stopped', reason),
};

/**
 * The look-ahead is off for the session, having `stopped` (it failed) or `could not be built`: the
 * operator hears what it means for them, and the console why. Not the run's error, and posted once.
 * A genuine engine panic is deterministic, though: playback, or a seek, that reaches the same tick
 * traps there too, so the notice defers that error rather than avoiding it.
 */
function lookAheadOff(what: 'stopped' | 'could not be built', reason: unknown): void {
  console.warn(`The look-ahead ${what}:`, reason);
  post({ type: 'notice', message: LOOK_AHEAD_OFF_NOTICE });
}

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
        // Rounded up: a timer rounded down would fire before the gate opens, and wait again.
        Math.max(0, Math.ceil(landsAt - performance.now())),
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
  // A seek on its way has the engine. After a failure nothing enters the engines again: the guard
  // keeps the catch below from posting its error every loop.
  if (!t || t.settling || failed) return;
  const began = performance.now();
  const n = pacer.due(began, MAX_TICKS_PER_LOOP);
  try {
    if (n > 0) {
      // At the end the guard stops stepping but keeps the rate, so seeking back resumes playback.
      const stepped = t.advance(n);
      const ms = performance.now() - began;
      if (stepped > 0) postFrame(ms / stepped, stepped, false);
    }
    // What is left of the loop goes to the look-ahead (`Timeline.work`, with no seek on its way),
    // unless the page is hidden. Its own errors stay in the timeline: they turn it off, and a
    // genuine engine panic stops the run only when playback or a seek reaches that tick.
    if (!hidden && performance.now() < began + LOOKAHEAD_MS) t.work(began + LOOKAHEAD_MS);
  } catch (e) {
    // A WASM trap in playback: stop stepping and show the error instead of a frozen scene.
    failed = true;
    pacer.setRate(0, performance.now());
    post({ type: 'error', message: message(e) });
  }
}

async function start(msg: Extract<ToWorker, { type: 'start' }>): Promise<void> {
  const stage = (s: LoadStage) => post({ type: 'progress', requestId: msg.requestId, stage: s });
  try {
    stage('engine');
    wasmMemory = (await init()).memory;
    const frameStrides = JSON.parse(WasmSim.frameStrides()) as Record<string, number>;
    const mismatches = strideMismatches(frameStrides);
    if (mismatches.length > 0) {
      throw new Error(`the engine and the web app disagree on the frame layout (${mismatches.join('; ')}); rebuild the WASM package`);
    }
    stage('files');
    const checkpointFetch = msg.checkpointUrl
      ? fetch(new URL(msg.checkpointUrl, scope.location.href))
          .then((r) => (r.ok ? r.arrayBuffer() : null))
          .catch(() => null)
      : Promise.resolve(null);
    const [loaded, checkpointBuf] = await Promise.all([loadScenario(fetch, msg.scenarioUrl, scope.location.href), checkpointFetch]);
    stage('simulation');
    // Nothing may reach the engines once freed, the look-ahead in the loop included.
    freeEngines(sim, ahead);
    sim = null;
    ahead = null;
    timeline = null;
    const build = () => new WasmSim(loaded.scenarioJson, loaded.headerJson, loaded.heights, loaded.roadsJson, msg.seed);
    const { sim: s, ahead: a } = buildEngines(
      () => {
        // Playback's engine reads the scenario's files first: its errors name them.
        try {
          return build();
        } catch (e) {
          throw new Error(withFileUrl(message(e), loaded.urls), { cause: e });
        }
      },
      // The look-ahead: the same scenario and seed, so its snapshots are the timeline's own. If it
      // cannot be built, the session goes on without one.
      msg.options.lookAhead ? build : null,
      (e) => lookAheadOff('could not be built', e),
    );
    sim = s;
    ahead = a;
    const duration = Number(s.durationTicks());
    // The URL's budget if it set one; else the device's where the browser reports its memory
    // (Chromium, in a secure context), and the laptop's 64 MiB everywhere else.
    const budget = msg.options.snapshotBudgetBytes ?? snapshotBudget((navigator as { deviceMemory?: number }).deviceMemory);
    timeline = new Timeline(s, duration, out, () => performance.now(), a, budget);
    for (const entry of msg.inputs ?? []) {
      if (!Number.isSafeInteger(entry.tick) || entry.tick <= 0 || entry.tick > duration) throw new Error('Replay input tick is outside this exercise');
      scheduleRecorded(s, entry); timeline.log.push(entry);
    }
    if (checkpointBuf) {
      try {
        const cp = decodeCheckpoint(checkpointBuf);
        const scenarioPath = new URL(msg.scenarioUrl, scope.location.href).pathname;
        const inputsMatch = JSON.stringify(msg.inputs ?? []) === JSON.stringify(cp.inputs ?? []);
        if (
          cp.engineVersion === WasmSim.engineVersion() &&
          cp.seed === String(msg.seed) &&
          scenarioPath.endsWith(cp.scenario) &&
          inputsMatch &&
          cp.tick > 0 &&
          cp.tick <= duration
        ) {
          timeline.seedCheckpoint(cp.tick, cp.snapshot, cp.events);
        }
      } catch (e) {
        console.warn('Ignoring tour checkpoint:', e);
      }
    }
    failed = false;
    lastTrailTick = -1;
    radioTick = null;
    const terrain = sessionTerrain(loaded);
    const session: SessionInfo = {
      // The search grid and sensor limits as the engine resolved them.
      ...decodeViewConfig(JSON.parse(s.viewConfigJson())),
      scenario: loaded.scenario,
      engineVersion: WasmSim.engineVersion(),
      tickHz: TICK_HZ,
      durationTicks: duration,
      drones: s.droneCount(),
      vehicles: s.vehicleCount(),
      terrain,
      roads: loaded.roads,
      frameStrides,
    };
    pacer.setRate(0, performance.now());
    post({ type: 'started', requestId: msg.requestId, session }, [terrain.heights.buffer as ArrayBuffer]);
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

/**
 * The worker's own fetches, as its resource timing lists them (the `resources` query, the §8.2 probe's cold load: E15):
 * each one's URL, the bytes transferred for it and its body's encoded bytes (so a warm cache shows), and its start on the
 * clock the page shares, as `postFrame`'s `at` is.
 */
function resources(): WorkerResource[] {
  return (performance.getEntriesByType('resource') as PerformanceResourceTiming[]).map((e) => ({ name: e.name, transferSize: e.transferSize, encodedBodySize: e.encodedBodySize, startTime: performance.timeOrigin + e.startTime }));
}

function query(msg: Extract<ToWorker, { type: 'query' }>): void {
  // The worker's fetches are its own, loaded or not.
  if (msg.kind === 'resources') {
    post({ type: 'queryResult', requestId: msg.requestId, result: resources() });
    return;
  }
  const s = sim;
  if (!s) {
    post({ type: 'error', requestId: msg.requestId, message: 'no simulation is loaded' });
    return;
  }
  try {
    let result: unknown;
    if (msg.kind === 'digest') {
      result = s.digestHex();
    } else if (msg.kind === 'memory') {
      result = { ...timeline!.memory(), wasmBytes: wasmMemory?.buffer.byteLength ?? 0 };
    } else if (msg.kind === 'inputLog') {
      result = timeline!.log.all();
    } else if (msg.kind === 'interferenceTruth') {
      result = decodeInterferenceTruth(JSON.parse(s.interferenceTruth()));

    } else if (msg.kind === 'drone') {
      const json = s.droneInfoJson(msg.id);
      result = json ? decodeDroneInfo(JSON.parse(json)) : null;
    } else if (msg.kind === 'station') {
      const json = s.stationDroneJson(msg.id);
      result = json ? decodeStationDrone(JSON.parse(json)) : null;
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
    case 'hidden':
      hidden = msg.hidden;
      break;
    case 'input':
      input(msg);
      break;
    case 'exercise':
      try {
        if (!timeline) throw new Error('no simulation is loaded');
        const tick = timeline.exercise(msg.exercise);
        post({type: 'inputScheduled', requestId: msg.requestId, tick});
      } catch (e) { post({type: 'error', requestId: msg.requestId, message: message(e)}); }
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
  // A seek with nothing waiting before it takes over, and the rate and the page's visibility go
  // through. A query goes through, answered once the frame the seek owes, if any, has posted
  // (`whenShown`). It answers for the tick the engine stands at, on the run the latest frame shows,
  // at or past that frame's tick.
  // So an answer is never drawn with a frame older than its tick: the view draws it only with a
  // frame at or after that tick (`answersFor`), and the next preview or the landing frame drops it.
  const waits = timeline?.settling && (msg.type === 'input' || msg.type === 'exercise' || msg.type === 'start' || (msg.type === 'seek' && held.length > 0));
  if (waits) held.push(msg);
  else handle(msg);
});
