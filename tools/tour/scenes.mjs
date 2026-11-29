#!/usr/bin/env node
// The tour's scenes, each found by its premise (docs/specs/2026-11-20-guide-and-tour.md, the addendum of 2026-11-28).
//
// A step of the tour (web/src/guide/steps.ts) opens a committed scenario at a seed and names moments of that run in its
// captions. A change of the engine's behaviour makes every run another run, and the moments move or leave it. This tool
// states what each step's scene must show, in terms of the engine's own record (its events, its frame layers as the
// station holds them, a drone's decision record), searches for the scene, and writes what it finds to
// docs/perf/tour/scenes.json. The steps' unit test (web/src/guide/steps.test.ts) holds every caption that names a moment
// to that file, and the browser test (web/e2e/guide.spec.ts) holds the words to the running app.
//
// The rule for every step: the step's own scenario; seeds 1 to 20 in order (seed 1 first, the seed every other scene
// link uses); in a seed, the earliest tick that meets the premise; the first seed that has one. Only a run's first
// eight minutes are searched (SEARCH_TICKS). The bound was set when the page simulated to a step's start before it
// showed it, 8.5 s on the desktop for a fifty-drone scene seven minutes in, so that a later scene would have kept a
// visitor waiting ten seconds or more. Each step now opens from a checkpoint of the engine's state at its start
// (web/tour/step-*.bin, tools/tour/build-checkpoints.mjs) in about two seconds, wherever in the run it starts. The
// bound stays: a page that cannot take its checkpoint simulates as before, and a wider search would be another rule,
// which could move scenes that have not moved.
//
// The premises, each written out where it is tested below:
//   1 Held at a glance (Valley Watch): the station's count stands one short of the scenario's vehicles, every track
//     held and one vehicle untracked, long enough to read two captions; then the last vehicle's track is confirmed and
//     the count stands at all of them held to the end of the step, the reading of the caption that says so and of the
//     last one after it. So no count the captions do not teach is on screen while the step is read.
//   2 Hand off before losing sight (Valley Watch): a drone that has held a vehicle's one slot for 20 s or more is
//     outbid, predicting the loss of its line of sight, by a drone that won the slot from it within the two seconds
//     before; it hands over within ten seconds; the station's row names both on the tick it is outbid and the newcomer
//     alone from the next; the vehicle is never unheld; each drone's own record still says so for as long as its
//     caption is read; and the count does not change from before the step opens to the tick it ends on, where the run
//     stops for its last caption.
//   3 Jammed (Valley Watch, contested): the scripted source switches on, and the station's first measured cell comes
//     within the measured-region gate's bound after it.
//   4 Cut off, still working (Cut Off): the cut's drones are all silent at the station within its contact time, stay
//     silent until the heal and are all heard again within a second of it; and on the tick the last is heard, one of
//     them, which by its own record has held one vehicle since before the cut, is the custodian its row names.
//   5 Cut off by terrain, back by itself (Stranded, with its order): the team is out before the order is made; one
//     drone climbs after it and the station hears that drone, then all six; the station's count of the order becomes
//     whole; and then the count of vehicles stands at all of them held for half a minute.
//
// The count on screen. Where a step's captions say what the count of vehicles held reads, no other count may be on
// screen while that step plays: a visitor just told "11/12 held" who sees "10/12 held · 1 unheld" is taught nothing by
// it. The rule binds the steps that say so, each from its first tick to its last.
//   1 says 11/12 and then 12/12: one short for `short_s` before the last vehicle is found, whole for `whole_s` after.
//   2 says the count stayed at 11/12: unchanged from `count_before_s` before the outbid tick, which holds the step's
//     first caption, to `count_after_s` after the handover, which holds the caption that says so. The step ends on that
//     tick: its last caption stops the run there (`steps.ts`, a hold), since on seed 5 the count stands 12.9 s after
//     the handover and no longer. At tick 2,916 the station's links show T007 with no custodian for one tick, and the
//     strip reads 10/12 held · 1 unheld. Until this rule bound it the step played on to T+05:11, 32.7 s after the
//     handover, and with `count_after_s` at 33 no seed of 1 to 20 has such a scene: so the scene stays and the step is
//     shorter.
//   5 says 3/3 at its end: whole for `held_all_s` from its last caption. The dips to 2/3 before it are played fast under
//     a caption that says the picture is settling.
// Steps 3 and 4 say what the Mesh readout and the radio's layers read, and their premises bind those. The count of
// vehicles held moves in them as their scene's own event, and no caption says what it reads.
//
// Build the Node package first (`bash tools/parity/parity.sh` does). About two and a half minutes on the desktop: step
// 1's search, six seeds with no such scene before the seventh, and step 2's, four before the fifth, are most of it.
//   node tools/tour/scenes.mjs           search, and rewrite docs/perf/tour/scenes.json
//   node tools/tour/scenes.mjs --check   search, and fail if the committed file differs
//   node tools/tour/scenes.mjs --step N  search for step N alone and print what is found; writes nothing
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compass, firstStretch, stretchAround } from './scenes-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'docs/perf/tour/scenes.json');
const require = createRequire(import.meta.url);
const { WasmSim } = require(join(ROOT, 'crates/skein-wasm/pkg-node/skein_wasm.js'));

/** Floats per row of each frame layer, as the engine reports them. */
const STRIDE = JSON.parse(WasmSim.frameStrides());
/** Field offsets the web app reads the same layers by (web/src/transport/frame.ts, pinned there to the engine's). */
const TRACK = { origin: 0, seq: 1, e: 2, n: 3, number: 13 };
const LINK = { drone: 0, origin: 1, seq: 2, kind: 3 };
const DRONE = { activity: 5 };
const VEHICLE = { holderOrigin: 4 };
const MESH = { heard: 0, fleet: 1, groupsOut: 2 };
/** The drone layer's activity codes (web/src/transport/frame.ts, `ACTIVITY_CODE`). */
const CUSTODY = 3;
const HANDOVER = 4;

const HZ = 10;
const SEEDS = 20;
/** A run's first eight minutes: a step that started later would take ten seconds or more to open where the page has to simulate to it. */
const SEARCH_TICKS = 4800;

/** How long each premise must stand, s: at least what the captions written for it take to read (`steps.test.ts` holds each caption inside the stretch found). */
const P = {
  /**
   * Step 1: the count one short, before the last vehicle is found, for its first two captions (10 s and 13 s at 1×); then
   * whole, after, to the end of the step: the caption that says so and the last one, read at 1× (5.3 s and 11.7 s).
   */
  short_s: 24,
  whole_s: 18,
  /** Step 2: the old custodian's hold before it is outbid; the newcomer's win before that tick, at most; the handover, at most. */
  held_s: 20,
  won_within_s: 2,
  handover_within_s: 10,
  /**
   * Step 2: the count unchanged from this long before the outbid tick (the step's first caption, 12.1 s) to this long
   * after the handover (the caption that says it stayed, 10 s, to the tick the step ends on); and how long each drone's
   * record must still say so after the handover.
   */
  count_before_s: 13,
  count_after_s: 10,
  handed_over_said_s: 10,
  won_said_s: 22,
  /** Step 4: heard again within this long of the heal. */
  heard_within_s: 1,
  /** Step 5: the count of vehicles whole for this long. */
  held_all_s: 30,
};

/** A scenario's simulation at `seed`, with the input log at `inputs` scheduled, and the scenario's own data. */
function open(path, seed, inputs) {
  const scenarioJson = readFileSync(join(ROOT, path), 'utf8');
  const scenario = JSON.parse(scenarioJson);
  const headerPath = join(ROOT, dirname(path), scenario.terrain);
  const headerJson = readFileSync(headerPath, 'utf8');
  const heights = new Uint8Array(readFileSync(join(dirname(headerPath), JSON.parse(headerJson).heights)));
  const roadsJson = readFileSync(join(ROOT, dirname(path), scenario.roads), 'utf8');
  const sim = new WasmSim(scenarioJson, headerJson, heights, roadsJson, BigInt(seed));
  if (inputs) for (const x of JSON.parse(readFileSync(join(ROOT, inputs), 'utf8'))) sim.scheduleInput(BigInt(x.tick), JSON.stringify(x.input));
  return { sim, scenario };
}

/**
 * One tick as the console's status strip and Tracks list read it, from the same layers by the same rule
 * (web/src/scene/holders.ts): `tracks` operator tracks, `held` of them reached by a custody link (a drone handing over
 * included), each track's custodians and the drones handing it over by its station number, the evaluator's count of
 * vehicles in custody, and the Mesh readout's heard, fleet and groups out.
 */
function read(sim) {
  const [t, l] = [sim.operatorTracks(), sim.custodyLinks()];
  const rows = new Map();
  let held = 0;
  const tracks = t.length / STRIDE.track;
  for (let k = 0; k < tracks; k++) {
    const o = k * STRIDE.track;
    const row = { custody: [], handover: [], e: t[o + TRACK.e], n: t[o + TRACK.n] };
    for (let i = 0; i + STRIDE.link <= l.length; i += STRIDE.link) {
      if (l[i + LINK.origin] !== t[o + TRACK.origin] || l[i + LINK.seq] !== t[o + TRACK.seq]) continue;
      (l[i + LINK.kind] === 1 ? row.handover : row.custody).push(l[i + LINK.drone]);
    }
    if (row.custody.length + row.handover.length > 0) held++;
    rows.set(t[o + TRACK.number], row);
  }
  const v = sim.vehicles();
  let evaluator = 0;
  for (let o = 0; o + STRIDE.vehicle <= v.length; o += STRIDE.vehicle) if (v[o + VEHICLE.holderOrigin] >= 0) evaluator++;
  const m = sim.mesh();
  return { tick: Number(sim.tick()), tracks, held, rows, evaluator, heard: m[MESH.heard], fleet: m[MESH.fleet], groupsOut: m[MESH.groupsOut] };
}

/** Drone `id`'s own decision record and where it truly is (`skein_engine::sim::DroneInfo`). */
const info = (sim, id) => JSON.parse(sim.droneInfoJson(id));
const sameSlot = (a, b) => a !== null && b !== null && a.index === b.index && a.track.origin === b.track.origin && a.track.seq === b.track.seq;
/** The station number of the track drone-side slot `slot` names, by the drone's own links to the operator picture. */
const numberOf = (i, slot) => i.numbers.find((x) => x.track.origin === slot.track.origin && x.track.seq === slot.track.seq)?.number ?? null;

/** Run `find(seed)` on seeds 1 to 20 in order: the first scene found, with the seeds tried before it. */
function firstSeed(find) {
  for (let seed = 1; seed <= SEEDS; seed++) {
    const scene = find(seed);
    if (scene !== null) return { seed, seeds_searched: seed, ...scene };
  }
  return null;
}

/**
 * Step 1. On every tick of `short_s` seconds the count stands at N − 1 held of N − 1 tracks, N the scenario's vehicles:
 * every track held, one vehicle untracked. On the next tick a track is confirmed (`TrackConfirmed`), the count is N held
 * of N tracks and the evaluator counts N vehicles in custody, so the track is the last vehicle's and no duplicate; and
 * the count stands at N of N on every tick of `whole_s` seconds from there, the rest of the step. Seed 1 has the first
 * part at tick 3,866 and not the second: a duplicate track is confirmed 6.5 s on, and the count reads 13 of 12.
 */
function heldAtAGlance(seed) {
  const { sim, scenario } = open('scenarios/valley-watch.json', seed);
  const n = scenario.vehicles.count;
  const counts = [];
  const confirmed = new Map();
  const evaluator = [];
  // Read for a minute past the search's end, so a stretch that begins at its edge is followed to where it ends.
  while (Number(sim.tick()) < SEARCH_TICKS + 60 * HZ) {
    sim.step();
    const r = read(sim);
    counts[r.tick] = `${r.held}/${r.tracks}`;
    evaluator[r.tick] = r.evaluator;
    for (const e of JSON.parse(sim.drainEventsJson())) if ('TrackConfirmed' in e.kind) confirmed.set(e.tick, e.kind.TrackConfirmed.number);
  }
  for (let t = 2; t <= SEARCH_TICKS; t++) {
    if (!confirmed.has(t) || counts[t] !== `${n}/${n}` || evaluator[t] !== n) continue;
    const short = stretchAround(counts, t - 1, `${n - 1}/${n - 1}`);
    const whole = stretchAround(counts, t, `${n}/${n}`);
    if (short === null || whole === null || t - short.from < P.short_s * HZ || whole.until - t + 1 < P.whole_s * HZ) continue;
    return { vehicles: n, short_from_tick: short.from, found_tick: t, found_number: confirmed.get(t), whole_through_tick: whole.until };
  }
  return null;
}

/**
 * Step 2. At tick t0 drone A's activity turns from Custody to Handover, and by its own record: it is outbid by B with
 * the loss of its line of sight predicted (`Outbid.los_loss_s` set), and it had held the same slot, the vehicle's only
 * one, for `held_s` or more. B's record says it won that slot from A within `won_within_s` before t0. A's record says it
 * handed over to B at t1, within `handover_within_s`. At the station the track has a number, and its row names A alone as
 * custodian from `count_before_s` before t0 until it names B too; both on t0; and B alone from t0 + 1 to `count_after_s`
 * after t1, A the drone handing over for the first of those ticks. The track is held on every tick of that stretch, and
 * the counts of held tracks and of tracks do not change in it. A's record still says it handed over to B
 * `handed_over_said_s` after t1, and B's that it won the slot from A, and holds it, `won_said_s` after t1.
 *
 * In two passes: the first finds each tick a drone is so outbid (a drone's record is asked only on the tick the drone
 * layer's activity code turns to Handover); the second runs to each such tick again and reads both records and the
 * row on every tick round it.
 */
function handOff(seed) {
  const { sim } = open('scenarios/valley-watch.json', seed);
  const drones = sim.droneCount();
  const code = new Float32Array(drones + 1);
  const outbid = [];
  while (Number(sim.tick()) < SEARCH_TICKS) {
    sim.step();
    const t = Number(sim.tick());
    const d = sim.drones();
    for (let id = 1; id <= drones; id++) {
      const now = d[(id - 1) * STRIDE.drone + DRONE.activity];
      const was = code[id];
      code[id] = now;
      if (now !== HANDOVER || was !== CUSTODY) continue;
      const a = info(sim, id);
      const why = a.record.reason;
      if (typeof why !== 'object' || !('Outbid' in why) || why.Outbid.los_loss_s === null || a.record.slot === null || a.record.slot.index !== 0) continue;
      const [by, slot] = [why.Outbid.by, a.record.slot];
      const b = info(sim, by);
      const number = numberOf(a, slot);
      if (number === null || !wonFrom(b.record, slot, id) || t - b.record.last_change_tick > P.won_within_s * HZ) continue;
      outbid.push({ t0: t, a: id, b: by, slot, number, los_loss_s: why.Outbid.los_loss_s, won_tick: b.record.last_change_tick, a_pos: a.pos, b_pos: b.pos });
    }
  }
  for (const c of outbid) {
    const scene = handOffAt(seed, c);
    if (scene !== null) return scene;
  }
  return null;
}

/** Whether record `r` says the drone holds `slot`, won from drone `from`. */
const wonFrom = (r, slot, from) => r.activity === 'Custody' && sameSlot(r.slot, slot) && typeof r.reason === 'object' && 'Won' in r.reason && r.reason.Won.from === from;
/** Whether record `r` says the drone handed over to drone `to`. */
const handedOverTo = (r, to) => typeof r.reason === 'object' && 'HandedOver' in r.reason && r.reason.HandedOver.to === to;

/** Step 2's second pass: the rest of the premise round one outbid tick, `c`, or null where a part of it fails. */
function handOffAt(seed, c) {
  const before = c.t0 - P.count_before_s * HZ;
  if (before < 2) return null;
  const { sim } = open('scenarios/valley-watch.json', seed);
  // Read from a minute before the outbid tick, to say since when the count has stood, and followed for a minute past
  // the latest handover the premise allows, to say how long each record stays as it is.
  sim.stepN(Math.max(before - 47 * HZ, 1) - 1);
  const last = c.t0 + (P.handover_within_s + 60) * HZ;
  const [counts, rows] = [[], []];
  let [heldSince, t1, saidUntil, wonUntil] = [null, null, null, null];
  while (Number(sim.tick()) < last) {
    sim.step();
    const r = read(sim);
    const t = r.tick;
    counts[t] = `${r.held}/${r.tracks}`;
    rows[t] = r.rows.get(c.number) ?? null;
    if (t === c.t0 - 1) {
      const rec = info(sim, c.a).record;
      if (rec.activity !== 'Custody' || !sameSlot(rec.slot, c.slot)) return null;
      heldSince = rec.last_change_tick;
    }
    if (t <= c.t0) continue;
    const [a, b] = [info(sim, c.a).record, info(sim, c.b).record];
    if (t1 === null) {
      if (a.activity === 'Handover') continue;
      if (a.activity !== 'Search' || !handedOverTo(a, c.b)) return null;
      t1 = t;
    }
    if (saidUntil === null && !handedOverTo(a, c.b)) saidUntil = t;
    if (wonUntil === null && !wonFrom(b, c.slot, c.a)) wonUntil = t;
    if (saidUntil !== null && wonUntil !== null) break;
  }
  if (heldSince === null || c.t0 - heldSince < P.held_s * HZ) return null;
  if (t1 === null || t1 - c.t0 > P.handover_within_s * HZ) return null;
  if ((saidUntil ?? last + 1) - t1 < P.handed_over_said_s * HZ || (wonUntil ?? last + 1) - t1 < P.won_said_s * HZ) return null;
  // The row: A alone, then both, both on t0, then B alone, the drone handing over beside it or gone; held throughout.
  const until = t1 + P.count_after_s * HZ;
  const names = (t, ...ids) => rows[t] !== null && rows[t] !== undefined && [...rows[t].custody].sort((x, y) => x - y).join() === ids.sort((x, y) => x - y).join();
  let both = c.t0;
  while (both - 1 >= before && names(both - 1, c.a, c.b)) both--;
  for (let t = before; t <= until; t++) {
    const ok = t < both ? names(t, c.a) && rows[t].handover.length === 0 : t <= c.t0 ? names(t, c.a, c.b) && rows[t].handover.length === 0 : names(t, c.b) && rows[t].handover.every((id) => id === c.a);
    if (!ok) return null;
  }
  const count = stretchAround(counts, c.t0, counts[c.t0]);
  if (count.from > before || count.until < until) return null;
  const [held, tracks] = counts[c.t0].split('/').map(Number);
  const track = rows[c.t0];
  return {
    track_number: c.number,
    from_drone: c.a,
    to_drone: c.b,
    held_since_tick: heldSince,
    won_tick: c.won_tick,
    row_both_from_tick: both,
    outbid_tick: c.t0,
    los_loss_s: c.los_loss_s,
    handed_over_tick: t1,
    // The last tick each record is known to say so: the tick before it changes, or the last tick followed.
    says_handed_over_through_tick: (saidUntil ?? last + 1) - 1,
    says_won_through_tick: (wonUntil ?? last + 1) - 1,
    count: { held, tracks, from_tick: count.from, through_tick: count.until },
    followed_through_tick: Number(sim.tick()),
    // Where each stood on the outbid tick, to the metre, and where the newcomer lay from the old custodian.
    at_outbid: {
      from_drone: { e: Math.round(c.a_pos.e), n: Math.round(c.a_pos.n) },
      to_drone: { e: Math.round(c.b_pos.e), n: Math.round(c.b_pos.n) },
      track: { e: Math.round(track.e), n: Math.round(track.n) },
      to_drone_lies: compass(c.b_pos.e - c.a_pos.e, c.b_pos.n - c.a_pos.n),
    },
  };
}

/**
 * Step 3. The scenario's first source switches on at its scripted second, and the station's first measured cell
 * (`InterferenceMeasured`) comes at or after that tick and within the gate's bound: the longest any of the gate's seeds
 * took (docs/perf/m2b/check-interference.json).
 */
function jammed(seed) {
  const { sim, scenario } = open('scenarios/valley-watch-contested.json', seed);
  const gate = JSON.parse(readFileSync(join(ROOT, 'docs/perf/m2b/check-interference.json'), 'utf8'));
  const bound = Math.max(...gate.seeds.map((s) => s.evidence.first_raised_tick - s.evidence.first_active_tick));
  const on = Math.round(scenario.jammers[0].on[0][0] * HZ);
  if (on > SEARCH_TICKS) return null;
  while (Number(sim.tick()) < on + bound) {
    sim.step();
    for (const e of JSON.parse(sim.drainEventsJson())) {
      if (!('InterferenceMeasured' in e.kind)) continue;
      return e.tick >= on ? { on_tick: on, first_measured_tick: e.tick, gate_bound_ticks: bound } : null;
    }
  }
  return null;
}

/**
 * Step 4. With N the fleet and K the drones the scenario's cut names: the Mesh readout stands at N heard and no group
 * out on the tick before the cut; at N − K heard and one group out within the scenario's contact time of the cut, and on
 * every tick from there to the heal; and at N heard and no group out within `heard_within_s` of the heal. On that tick one
 * of the K, by its own record, holds a vehicle's one slot it has held since before the cut, and the station's row for
 * that track names it as its only custodian: the lowest-numbered such drone.
 */
function cutOff(seed) {
  const { sim, scenario } = open('scenarios/cut-off.json', seed);
  const cut = scenario.link_cuts[0];
  const gate = JSON.parse(readFileSync(join(ROOT, 'docs/perf/m2a/check-contact.json'), 'utf8'));
  const [from, to, n, k] = [Math.round(cut.from_s * HZ), Math.round(cut.to_s * HZ), scenario.fleet.count, cut.nodes.length];
  if (to > SEARCH_TICKS) return null;
  const mesh = [];
  while (Number(sim.tick()) < to + P.heard_within_s * HZ) {
    sim.step();
    const r = read(sim);
    mesh[r.tick] = `${r.heard}/${r.fleet} ${r.groupsOut}`;
    if (r.tick < to || mesh[r.tick] !== `${n}/${n} 0`) continue;
    const silent = firstStretch(mesh, from, `${n - k}/${n} 1`);
    if (mesh[from - 1] !== `${n}/${n} 0` || silent === null || silent.from - from > gate.contact_s * HZ || silent.until < to - 1) return null;
    for (const id of [...cut.nodes].sort((x, y) => x - y)) {
      const i = info(sim, id);
      const rec = i.record;
      if (rec.activity !== 'Custody' || rec.slot === null || rec.slot.index !== 0 || rec.last_change_tick >= from) continue;
      const number = numberOf(i, rec.slot);
      const row = number === null ? null : r.rows.get(number);
      if (!row || row.custody.join() !== String(id)) continue;
      return { fleet: n, cut_drones: k, cut_from_tick: from, cut_to_tick: to, all_silent_tick: silent.from, all_heard_tick: r.tick, returning: { drone: id, track_number: number, held_since_tick: rec.last_change_tick } };
    }
    return null;
  }
  return null;
}

/**
 * Step 5. Stranded with the order its input log gives. With N the fleet and V the vehicles: the Mesh readout falls to
 * none heard (`out_tick`) before the order's tick; a drone's own record first shows a climb after the order
 * (`climb_tick`, by `climb_drone`); the station hears that drone again first (`heard_tick`, its `ContactRegained`), then
 * all N (`all_heard_tick`); the station's count of the order becomes N of N (`IntentReceipt`, `order_whole_tick`); and
 * the count of vehicles stands at V held of V tracks on every tick of `held_all_s` seconds from `held_all_tick`, the
 * first such tick after the order is whole.
 */
function stranded(seed) {
  const inputs = 'scenarios/inputs/stranded-order.json';
  const { sim, scenario } = open('scenarios/stranded.json', seed, inputs);
  const order = JSON.parse(readFileSync(join(ROOT, inputs), 'utf8'))[0].tick;
  const [n, v] = [scenario.fleet.count, scenario.vehicles.count];
  const s = { order_tick: order, out_tick: null, climb_tick: null, climb_drone: null, heard_tick: null, heard_drone: null, all_heard_tick: null, order_whole_tick: null, held_all_tick: null };
  const counts = [];
  while (Number(sim.tick()) < SEARCH_TICKS) {
    sim.step();
    const r = read(sim);
    const t = r.tick;
    counts[t] = `${r.held}/${r.tracks}`;
    if (s.out_tick === null && t > 1 && r.heard === 0 && r.groupsOut > 0) s.out_tick = t;
    if (s.out_tick !== null && s.climb_tick === null) {
      for (let id = 1; id <= n; id++) {
        const climb = info(sim, id).climb ?? null;
        if (climb === null) continue;
        [s.climb_tick, s.climb_drone] = [climb.tick, id];
        break;
      }
    }
    for (const e of JSON.parse(sim.drainEventsJson())) {
      if ('ContactRegained' in e.kind && s.out_tick !== null && s.heard_tick === null) [s.heard_tick, s.heard_drone] = [e.tick, e.kind.ContactRegained.drone];
      if ('IntentReceipt' in e.kind && e.kind.IntentReceipt.received === e.kind.IntentReceipt.fleet && e.tick > order && s.order_whole_tick === null) s.order_whole_tick = e.tick;
    }
    if (s.heard_tick !== null && s.all_heard_tick === null && r.heard === n) s.all_heard_tick = t;
    if (s.order_whole_tick !== null && s.held_all_tick === null && t - P.held_all_s * HZ > s.order_whole_tick) {
      const from = t - P.held_all_s * HZ;
      const whole = stretchAround(counts, from, `${v}/${v}`);
      if (whole !== null && whole.from === from && whole.until >= t) s.held_all_tick = from;
    }
    if (s.held_all_tick !== null) break;
  }
  if (Object.values(s).some((x) => x === null)) return null;
  if (!(s.out_tick < order && order < s.climb_tick && s.climb_tick < s.heard_tick && s.heard_drone === s.climb_drone && s.heard_tick <= s.all_heard_tick && s.all_heard_tick <= s.order_whole_tick)) return null;
  return { fleet: n, vehicles: v, inputs, ...s };
}

const STEPS = [
  { title: 'Held at a glance', scenario: 'scenarios/valley-watch.json', find: heldAtAGlance },
  { title: 'Hand off before losing sight', scenario: 'scenarios/valley-watch.json', find: handOff },
  { title: 'Jammed', scenario: 'scenarios/valley-watch-contested.json', find: jammed },
  { title: 'Cut off, still working', scenario: 'scenarios/cut-off.json', find: cutOff },
  { title: 'Cut off by terrain, back by itself', scenario: 'scenarios/stranded.json', find: stranded },
];

const only = process.argv.includes('--step') ? Number(process.argv[process.argv.indexOf('--step') + 1]) : null;
const scenes = STEPS.map((step, i) => {
  if (only !== null && only !== i + 1) return null;
  const scene = firstSeed(step.find);
  if (scene === null) throw new Error(`step ${i + 1}, ${step.title}: no seed of 1 to ${SEEDS} meets its premise in ${step.scenario}`);
  console.error(`step ${i + 1}, ${step.title}: seed ${scene.seed}`);
  return { step: i + 1, title: step.title, scenario: step.scenario, ...scene };
});

if (only !== null) {
  console.log(JSON.stringify(scenes[only - 1], null, 2));
} else {
  const text = `${JSON.stringify({ generator: 'node tools/tour/scenes.mjs', engine: WasmSim.engineVersion(), tick_hz: HZ, seeds: SEEDS, search_ticks: SEARCH_TICKS, premise: P, steps: scenes }, null, 2)}\n`;
  if (process.argv.includes('--check')) {
    let committed = '';
    try {
      committed = readFileSync(OUT, 'utf8');
    } catch {
      // Missing: out of date.
    }
    if (committed !== text) {
      console.error(`${OUT} is out of date: the tour's scenes have moved. Run node tools/tour/scenes.mjs, then follow the new record in web/src/guide/steps.ts`);
      process.exit(1);
    }
    console.log(`${OUT}: up to date (${scenes.map((s) => `step ${s.step} seed ${s.seed}`).join(', ')})`);
  } else {
    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(OUT, text);
    console.log(`wrote ${OUT} (${scenes.map((s) => `step ${s.step} seed ${s.seed}`).join(', ')})`);
  }
}
