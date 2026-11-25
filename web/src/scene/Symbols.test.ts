import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONTACT, CONTACT_CODE, CONTACT_STRIDE, FLEET, FLEET_STRIDE, MESH, TRACK, TRACK_STRIDE, VEHICLE, VEHICLE_STRIDE } from '../transport/frame';
import type { SessionInfo, SimEvent } from '../transport/types';
import { type Hover, type Selection, useStore } from '../state/store';
import { LOST_MARK_S, alertLog } from '../ui/alerts';
import { numberName } from '../ui/trackNames';
import { MAP_HEIGHT_M, TOP_DOWN, frameStage, newPose, placeMap, stageCameras } from './cameraMath';
import { newFocus, updateFocus } from './focus';
import { MAX_GROUPS, collectGroups } from './contact';
import { type FrameCache, MAX_DRONES, MAX_TRACKS, MAX_VEHICLES, newFrameCache } from './frameCache';
import { DRONE_GROUPED, DRONE_SILENT, GHOST_UNTRACKED, MARK, MAX_LOST_MARKS, MAX_MARKS, TRACK_HELD, TRACK_HIGH, TRACK_MARK, TRACK_SHORT, marks, pick, pickUnder } from './marks';
import { MAX_NAMED } from '../ui/timelineMath';
import { COLORS, DIM } from './palette';
import { sceneStats } from './sceneStats';
import { type AlertMarks, SYMBOL_CAPACITY, newSymbolScratch, stationAnchor, writeSymbols } from './Symbols';
import { BOX_PX, SYMBOLS, cellOf, droneCell, trackCell } from './symbolGeometry';
import { SymbolWriter } from './symbolWriter';
import { LIFT_M } from './Tracks';

/** A display frame at its maxima: every drone 500 m above the ground, every track, custody on each, every vehicle. */
function fullFrame(): FrameCache {
  const c = newFrameCache();
  c.contactCount = MAX_DRONES;
  c.fleetCount = MAX_DRONES;
  for (let i = 0; i < MAX_DRONES; i++) {
    const o = i * FLEET_STRIDE;
    c.fleet[o + FLEET.id] = i + 1;
    c.fleet[o + FLEET.e] = i;
    c.fleet[o + FLEET.u] = 500;
    c.fleetGround[i] = 0;
    c.contact[i * CONTACT_STRIDE + CONTACT.activity] = 3;
  }
  c.trackCount = MAX_TRACKS;
  for (let i = 0; i < MAX_TRACKS; i++) {
    const o = i * TRACK_STRIDE;
    c.tracks[o + TRACK.origin] = 1;
    c.tracks[o + TRACK.seq] = i;
    c.tracks[o + TRACK.e] = i;
  }
  c.vehicleCount = MAX_VEHICLES;
  for (let v = 0; v < MAX_VEHICLES; v++) {
    c.vehicles[v * VEHICLE_STRIDE + VEHICLE.e] = v;
    c.vehicles[v * VEHICLE_STRIDE + VEHICLE.holderOrigin] = -1;
  }
  return c;
}

/** An orthographic camera at 1 m per px on an 800 × 600 px stage, looking north (side on) or straight down. */
function camera(sideOn: boolean): THREE.OrthographicCamera {
  const cam = new THREE.OrthographicCamera(-400, 400, 300, -300, 1, 5000);
  if (sideOn) cam.position.set(0, 0, 1000);
  else {
    cam.position.set(0, 1000, 0);
    cam.up.set(0, 0, -1);
  }
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return cam;
}

/** The focus a frame of `c` has with `selection`: what its links relate to it. */
function focusOn(c: FrameCache, selection: Selection | null) {
  const f = newFocus();
  updateFocus(f, selection, c.links);
  return f;
}

const count = (kind: number) => Array.from(marks.kind.subarray(0, marks.count)).filter((k) => k === kind).length;
/** The index of the first mark of `kind` this frame (straight down no foot is drawn, so it is its instance's index too). */
const markOf = (kind: number) => Array.from(marks.kind.subarray(0, marks.count)).indexOf(kind);

/** A drop at `tick` of station number `number`, last measured at (e, n) at `measured`, with no neighbor: a lost track. */
const dropped = (tick: number, number: number, e: number, n: number, measured: number): SimEvent => ({
  tick,
  kind: { TrackDropped: { track: { origin: 9, seq: number }, number, last_measured: { e, n, tick: measured }, neighbor: null } },
});

/** The real event logs `tools/fixtures/alert-logs.mjs` writes from the engine (Task 1 review's cases for this task). */
const LOGS = JSON.parse(readFileSync(new URL('../ui/fixtures/alert-logs.json', import.meta.url), 'utf8')) as { lost: { events: SimEvent[] }; duplicates: { seed: number; events: SimEvent[] }[] };

/**
 * A display frame of one track, (1, 1) numbered `number` at the origin, fresh, of `slots`, with a custody link from each of
 * `custodians` and a handing-over link from each of `handing`.
 */
function frameOneTrack({ number, slots, custodians, handing = [] }: { number: number; slots: number; custodians: number[]; handing?: number[] }): FrameCache {
  const c = newFrameCache();
  c.trackCount = 1;
  Object.assign(c.tracks, { [TRACK.origin]: 1, [TRACK.seq]: 1, [TRACK.number]: number, [TRACK.slots]: slots, [TRACK.age]: 1 });
  c.links = new Float32Array([...custodians.flatMap((d) => [d, 1, 1, 0]), ...handing.flatMap((d) => [d, 1, 1, 1])]);
  return c;
}

describe('writeSymbols', () => {
  test("the buffer holds the worst case: every ghost, every drone's ghost, the station, every drone with its foot, every track, the most group anchors, the most lost marks, a selection, a hover and a jump's pulses", () => {
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(true), 800, 600);
    const c = fullFrame();
    c.tick = 1000;
    // Truth's drone layer (U1): every drone, each one silent below, so each has its ghost at its true position too.
    c.droneCount = MAX_DRONES;
    // Every drone silent, in `MAX_GROUPS` display groups of `MAX_DRONES / MAX_GROUPS` each, each labeled by its lowest id
    // (CONTACT's `group`), gathered as `displayFrame` gathers them: an anchor each, a mark with no instance (U4).
    const size = MAX_DRONES / MAX_GROUPS;
    for (let i = 0; i < MAX_DRONES; i++) {
      const id = i + 1;
      c.contact.set([id, CONTACT_CODE.silent, 3, -1, -1, 0, id - (i % size)], i * CONTACT_STRIDE);
    }
    collectGroups(c);
    expect([c.groups, size]).toEqual([MAX_GROUPS, 4]);
    const named = Array.from({ length: MAX_NAMED }, (_, i) => i + 1);
    // More losses within the last 60 s than the writer draws: the newest `MAX_LOST_MARKS`, so the rings after them fit.
    const losses = Array.from({ length: MAX_LOST_MARKS + 4 }, (_, i) => dropped(500 + i, 100 + i, 10 * i, 0, 400));
    const alerts: AlertMarks = { log: alertLog(losses, 10), acks: new Map(), ground: () => 0 };
    c.lens = 'truth';
    const scratch = newSymbolScratch();
    scratch.sources = { tick: c.tick, grid: { cols: 2, rows: 2, cell_m: 500 }, jammers: Array.from({ length: 4 }, (_, id) => ({ id, site: { e: 0, n: 0 }, pos: { e: id, n: 0, u: 0 }, power_w: 1, active: true, footprint: [0] })) };
    writeSymbols(w, c, scratch, { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, { kind: 'drone', id: MAX_DRONES }), { kind: 'drone', id: 1 }, named, 0, alerts);
    expect(SYMBOL_CAPACITY).toBe(MAX_VEHICLES + 1 + MAX_DRONES + MAX_TRACKS + MAX_DRONES + MAX_LOST_MARKS + 2 + 1 + MAX_NAMED + MAX_DRONES + 4);
    expect(w.finish()).toBe(SYMBOL_CAPACITY);
    // Every drone is drawn and pickable, the last put ones included, every drone's ghost, every group's anchor, and the
    // newest lost marks.
    expect([count(MARK.ghost), count(MARK.droneGhost), count(MARK.station), count(MARK.track), count(MARK.drone), count(MARK.group), count(MARK.lost)]).toEqual([
      MAX_VEHICLES,
      MAX_DRONES,
      1,
      MAX_TRACKS,
      MAX_DRONES,
      MAX_GROUPS,
      MAX_LOST_MARKS,
    ]);
    // The newest lost marks, then every vehicle's ghost: untracked, each is drawn over the picture (design §4.5). The drone
    // ghosts, drawn before the station, leave this tail as it is.
    const lost = marks.count - MAX_VEHICLES - MAX_LOST_MARKS - 4;
    expect(Array.from(marks.a.subarray(lost, lost + MAX_LOST_MARKS))).toEqual(Array.from({ length: MAX_LOST_MARKS }, (_, i) => 100 + MAX_LOST_MARKS + 3 - i));
    expect(Array.from(marks.kind.subarray(marks.count - MAX_VEHICLES - 4, marks.count - 4)).every((k) => k === MARK.ghost)).toBe(true);
    expect(count(MARK.jammer)).toBe(4);
    expect(sceneStats.sourceMarkers).toBe(4);
    expect(marks.count).toBe(MAX_MARKS);
    // Exactly `MAX_LOST_MARKS` squares among the instances drawn, not only among the marks recorded, and the 4 older ones
    // counted, not dropped unseen (Task 8 review m-4, RM6); the last instance is the last pulse, whole.
    const cells = Array.from({ length: SYMBOL_CAPACITY }, (_, i) => w.cell.getX(i));
    expect([cells.filter((x) => x === cellOf('lost')).length, sceneStats.lostUndrawn]).toEqual([MAX_LOST_MARKS, 4]);
    expect([w.cell.getX(SYMBOL_CAPACITY - 1), w.size.getX(SYMBOL_CAPACITY - 1), w.anchor.getX(SYMBOL_CAPACITY - 1)]).toEqual([cellOf('selection'), BOX_PX, MAX_NAMED - 1]);
    // Within the cap, none is left undrawn.
    c.tick = 500;
    w.begin(camera(true), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null), null, [], 1, alerts);
    expect([count(MARK.lost), sceneStats.lostUndrawn]).toEqual([1, 0]);
  });

  test('the triangle on the tick its entry opens, a tick that is no whole second: the display frame\'s own tick, not a rounded one (C4; Task 8 review P1)', () => {
    const c = frameOneTrack({ number: 39, slots: 2, custodians: [7] });
    const log = alertLog([{ tick: 107, kind: { CustodyShort: { track: { origin: 1, seq: 1 }, number: 39, held: 1, slots: 2 } } }], 10);
    const cellAt = (tick: number) => {
      c.tick = tick;
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null), null, [], 1, { log, acks: new Map(), ground: () => 0 });
      return w.cell.getX(markOf(MARK.track));
    };
    expect([cellAt(206), cellAt(207)]).toEqual([trackCell({ held: true, high: false, mark: false }), trackCell({ held: true, high: false, mark: true })]);
  });

  test('the lost square stands on the ground at its last measured (e, n), not (n, e) (Task 8 review P3)', () => {
    const c = newFrameCache();
    c.tick = 500;
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null), null, [], 1, { log: alertLog([dropped(500, 41, 1270, 645, 200)], 10), acks: new Map(), ground: (e, n) => e / 10 + n / 100 });
    expect(w.anchor.getY(markOf(MARK.lost))).toBeCloseTo(127 + 6.45 + LIFT_M, 4);
  });

  test('a short track carries the attention mark once its custody entry is open, not before (F44; C5)', () => {
    const c = frameOneTrack({ number: 39, slots: 2, custodians: [7] });
    const log = alertLog([{ tick: 100, kind: { CustodyShort: { track: { origin: 1, seq: 1 }, number: 39, held: 1, slots: 2 } } }], 10);
    const cellAt = (tick: number, selection: Selection | null = null) => {
      c.tick = tick;
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, selection), null, [], 1, { log, acks: new Map(), ground: () => 0 });
      // With the track selected it is drawn again under its ring, last but one: the symbol the loop drew.
      const again = selection ? [w.cell.getX(w.finish() - 2)] : [];
      return [w.cell.getX(markOf(MARK.track)), marks.state[markOf(MARK.track)], ...again];
    };
    expect(cellAt(199)).toEqual([trackCell({ held: true, high: false, mark: false }), TRACK_HELD | TRACK_SHORT]);
    expect(cellAt(200)).toEqual([trackCell({ held: true, high: false, mark: true }), TRACK_HELD | TRACK_SHORT | TRACK_MARK]);
    const marked = trackCell({ held: true, high: false, mark: true });
    expect(cellAt(200, { kind: 'track', origin: 1, seq: 1 })).toEqual([marked, TRACK_HELD | TRACK_SHORT | TRACK_MARK, marked]);
    // Without the log (no entry to read) the short track carries no triangle; it is still short by its counts.
    c.tick = 200;
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null));
    expect([w.cell.getX(markOf(MARK.track)), marks.state[markOf(MARK.track)]]).toEqual([trackCell({ held: true, high: false, mark: false }), TRACK_HELD | TRACK_SHORT]);
  });

  test("short by the custody rule's counts: a custodian and a handover of two slots is short; a handover alone, or two custodians, is not (C3)", () => {
    const flags = (custodians: number[], handing: number[]) => {
      const c = frameOneTrack({ number: 39, slots: 2, custodians, handing });
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null));
      return marks.state[markOf(MARK.track)] & (TRACK_HELD | TRACK_SHORT);
    };
    expect([flags([7], [8]), flags([], [8]), flags([7, 8], []), flags([], [])]).toEqual([TRACK_HELD | TRACK_SHORT, TRACK_HELD, TRACK_HELD, 0]);
  });

  test('a lost track leaves a hollow square in the alert ink at its last measured position for 60 s, until acknowledged (ruling 4)', () => {
    const c = fullFrame();
    const drop = { tick: 500, kind: { TrackDropped: { track: { origin: 9, seq: 9 }, number: 41, last_measured: { e: 1270, n: 645, tick: 200 }, neighbor: null } } } as SimEvent;
    const log = alertLog([drop], 10);
    const lostAt = (tick: number, acks = new Map<string, number>()) => {
      c.tick = tick;
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null), null, [], 1, { log, acks, ground: () => 600 });
      const k = Array.from({ length: marks.count }, (_, i) => i).find((i) => marks.kind[i] === MARK.lost);
      return k === undefined ? null : [marks.a[k], marks.b[k], marks.value[k], marks.cell[k]];
    };
    expect(lostAt(500)).toEqual([41, 500, 200, cellOf('lost')]);
    expect([lostAt(499), lostAt(1099) !== null, lostAt(1100), lostAt(600, new Map([['lost:41:500@500', 500]]))]).toEqual([null, true, null, null]);
    expect(LOST_MARK_S).toBe(60);
  });

  test('the lost square stands over the tracks and the fleet, under the selection ring, in the alert ink at full strength whatever is selected (ruling 4)', () => {
    const c = fullFrame();
    c.tick = 500;
    const log = alertLog([dropped(500, 41, 1270, 645, 200)], 10);
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    // A drone selected: everything it does not relate to dims, the station among them; the alert never does.
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, { kind: 'drone', id: 3 }), null, [], 1, { log, acks: new Map(), ground: () => 600 });
    const n = w.finish();
    const k = markOf(MARK.lost);
    const alert = new THREE.Color(COLORS.alert);
    expect([w.cell.getX(k), w.alpha.getX(k), w.size.getX(k)]).toEqual([cellOf('lost'), 1, BOX_PX]);
    [alert.r, alert.g, alert.b].forEach((ch, j) => expect(w.tint.getComponent(k, j)).toBeCloseTo(ch, 6));
    // At the last measured position, on the ground there and lifted as a track is: east, up, minus north.
    expect([w.anchor.getX(k), w.anchor.getY(k), w.anchor.getZ(k)]).toEqual([1270, 600 + LIFT_M, -645]);
    // After every track and drone; then the untracked ghosts (every vehicle of this frame: design §4.5), then the selected
    // drone again and its ring, last.
    expect(Math.max(...[MARK.track, MARK.drone].map((kind) => marks.kind.subarray(0, marks.count).lastIndexOf(kind)))).toBeLessThan(k);
    expect([k, w.cell.getX(n - 1)]).toEqual([n - 3 - MAX_VEHICLES, cellOf('selection')]);
    expect(Array.from({ length: MAX_VEHICLES }, (_, i) => w.cell.getX(k + 1 + i)).every((x) => x === cellOf('ghost-untracked'))).toBe(true);
  });

  test('the real cases: a track Cut Off loses leaves its square for 60 s from its drop; a likely duplicate leaves none (Task 1 review)', () => {
    const c = newFrameCache();
    const lostAt = (events: SimEvent[], tick: number) => {
      c.tick = tick;
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null), null, [], 1, { log: alertLog(events, 10), acks: new Map(), ground: () => 0 });
      const k = markOf(MARK.lost);
      return k < 0 ? null : { number: marks.a[k], onset: marks.b[k], measured: marks.value[k], e: w.anchor.getX(k), n: -w.anchor.getZ(k) };
    };
    // The lost track's log ends in its drop, with no neighbor, as the engine logged it: the square is that drop's, at its
    // last measured position, from the tick it was dropped. Read from the log, so it holds whichever track the log is of
    // (Cut Off seed 10's T013, dropped at 3,297 and last measured at 2,997, as this is written).
    const lost = LOGS.lost.events;
    const last = lost.at(-1)!;
    if (!('TrackDropped' in last.kind) || last.kind.TrackDropped.neighbor !== null) throw new Error("the lost track's log does not end in a drop with no neighbor");
    const { number, last_measured: where } = last.kind.TrackDropped;
    const square = { number, onset: last.tick, measured: where.tick, e: Math.fround(where.e), n: Math.fround(where.n) };
    const end = last.tick + LOST_MARK_S * 10;
    expect([lostAt(lost, last.tick - 1), lostAt(lost, last.tick), lostAt(lost, end - 1), lostAt(lost, end)]).toEqual([null, square, square, null]);
    // The likely duplicates, each dropped beside a neighbor (two of Valley Watch's seeds and one of Cut Off's): an Info
    // entry, no square.
    expect(LOGS.duplicates.length).toBe(3);
    for (const d of LOGS.duplicates) {
      const drop = d.events.at(-1)!;
      if (!('TrackDropped' in drop.kind) || drop.kind.TrackDropped.neighbor === null) throw new Error(`seed ${d.seed}: the log does not end in a drop beside a neighbor`);
      expect([d.seed, ...[0, 1, 300, 599].map((s) => lostAt(d.events, drop.tick + s))]).toEqual([d.seed, null, null, null, null]);
    }
  });

  test('writing the symbols, lost marks and entry triangles included, writes nothing to the store: no frame loop does (Review Focus 3)', () => {
    const c = frameOneTrack({ number: 39, slots: 2, custodians: [7] });
    c.tick = 600;
    const log = alertLog([{ tick: 100, kind: { CustodyShort: { track: { origin: 1, seq: 1 }, number: 39, held: 1, slots: 2 } } }, dropped(500, 41, 0, 0, 200)], 10);
    let writes = 0;
    const off = useStore.subscribe(() => writes++);
    try {
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null), null, [], 1, { log, acks: new Map(), ground: () => 0 });
      expect([count(MARK.lost), marks.state[markOf(MARK.track)] & TRACK_MARK]).toEqual([1, TRACK_MARK]);
    } finally {
      off();
    }
    expect(writes).toBe(0);
  });

  test('truth ghosts: hollow and grey at each tracked vehicle, drawn first, beneath everything; bold at each untracked one, over everything', () => {
    const c = newFrameCache();
    c.trackCount = 2;
    for (let i = 0; i < 2; i++) {
      c.tracks[i * TRACK_STRIDE + TRACK.origin] = 1;
      c.tracks[i * TRACK_STRIDE + TRACK.seq] = i + 1;
    }
    // Vehicle 0 is held by track 1.1 under the evaluator's rule; vehicle 1 by none.
    c.vehicleCount = 2;
    c.vehicles.set([100, 200, 30, 0, 1, 1, 400, 250, 35, 0, -1, -1]);
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null));
    const n = w.finish();
    const truth = new THREE.Color(COLORS.truth);
    // The tracked ghost first; the untracked one last (nothing selected: no redraw after it).
    const untracked = marks.count - 1;
    expect([marks.kind[0], marks.a[0], w.cell.getX(0), w.alpha.getX(0), marks.state[0]]).toEqual([MARK.ghost, 0, cellOf('ghost'), 1, 0]);
    expect([marks.kind[untracked], marks.a[untracked], w.cell.getX(n - 1), w.alpha.getX(n - 1), marks.state[untracked]]).toEqual([MARK.ghost, 1, cellOf('ghost-untracked'), 1, GHOST_UNTRACKED]);
    for (const k of [0, n - 1]) [truth.r, truth.g, truth.b].forEach((ch, j) => expect(w.tint.getComponent(k, j)).toBeCloseTo(ch, 6));
    expect([w.anchor.getX(0), w.anchor.getY(0), w.anchor.getZ(0)]).toEqual([100, 30 + LIFT_M, -200]);
    expect([w.anchor.getX(n - 1), w.anchor.getY(n - 1), w.anchor.getZ(n - 1)]).toEqual([400, 35 + LIFT_M, -250]);
    expect(marks.kind[1]).toBe(MARK.station);

    // With a track selected, the ghost of the vehicle it holds stays at full strength, and so does the untracked one, which
    // never dims; with another selected, the held vehicle's ghost dims. Whatever is selected, the tracked ghost keeps its own
    // thin cell and no untracked flag, its own track's selection included: only an untracked vehicle is drawn bold (C9).
    const ghosts = (selection: Selection) => {
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, selection));
      w.finish();
      // Looking straight down every instance before the untracked ghost is a mark, so mark i is instance i.
      const at = Array.from({ length: marks.count }, (_, i) => i).filter((i) => marks.kind[i] === MARK.ghost);
      return at.map((i) => [marks.a[i], w.cell.getX(i), w.alpha.getX(i), marks.state[i]]);
    };
    const [thin, bold] = [cellOf('ghost'), cellOf('ghost-untracked')];
    expect(ghosts({ kind: 'track', origin: 1, seq: 1 })).toEqual([[0, thin, 1, 0], [1, bold, 1, GHOST_UNTRACKED]]);
    expect(ghosts({ kind: 'track', origin: 1, seq: 2 })).toEqual([[0, thin, Math.fround(DIM), 0], [1, bold, 1, GHOST_UNTRACKED]]);
  });

  test('in Truth an untracked vehicle draws its bold cell once, over every picture symbol, undimmed; a tracked one its own cell beneath them (C9)', () => {
    // Two vehicles, 0 held by track (1, 0) and 1 by none; that one track, unheld; two searching drones; nothing selected.
    const c = newFrameCache();
    c.trackCount = 1;
    [c.tracks[TRACK.origin], c.tracks[TRACK.seq]] = [1, 0];
    c.contactCount = c.fleetCount = 2;
    for (let i = 0; i < 2; i++) {
      [c.fleet[i * FLEET_STRIDE + FLEET.id], c.fleet[i * FLEET_STRIDE + FLEET.e], c.fleet[i * FLEET_STRIDE + FLEET.u]] = [i + 1, 100 * i, 500];
      c.contact[i * CONTACT_STRIDE + CONTACT.activity] = 2;
    }
    c.vehicleCount = 2;
    [c.vehicles[VEHICLE.holderOrigin], c.vehicles[VEHICLE.holderSeq]] = [1, 0];
    c.vehicles[VEHICLE_STRIDE + VEHICLE.holderOrigin] = -1;
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(true), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null));
    const cells = Array.from({ length: w.finish() }, (_, i) => w.cell.getX(i));
    const [tracked, untracked] = [cells.indexOf(cellOf('ghost')), cells.indexOf(cellOf('ghost-untracked'))];
    expect([cells.filter((x) => x === cellOf('ghost')).length, cells.filter((x) => x === cellOf('ghost-untracked')).length]).toEqual([1, 1]);
    expect(tracked).toBeLessThan(cells.indexOf(trackCell({ held: false, high: false, mark: true })));
    expect(untracked).toBeGreaterThan(cells.lastIndexOf(droneCell('search')));
    expect(w.alpha.getX(untracked)).toBe(1);

    // With drone 1 selected, which relates to neither vehicle: the tracked ghost dims, the untracked one never does, and it
    // stands under the selected drone's redraw and its ring, the last two.
    w.begin(camera(true), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, { kind: 'drone', id: 1 }));
    const n = w.finish();
    const again = Array.from({ length: n }, (_, i) => w.cell.getX(i));
    const [dimmed, bold] = [again.indexOf(cellOf('ghost')), again.indexOf(cellOf('ghost-untracked'))];
    expect([w.alpha.getX(dimmed), w.alpha.getX(bold)]).toEqual([Math.fround(DIM), 1]);
    expect([bold, again[n - 2], again[n - 1]]).toEqual([n - 3, droneCell('search'), cellOf('selection')]);
  });

  test("the selected drone's redraw takes its own fleet row's state: CONTACT's, read by row, not by id (M2 §9)", () => {
    // Drones 2 and 5 in fleet rows 0 and 1, so no id is its row: D2 last heard in custody, D5 searching.
    const c = newFrameCache();
    c.fleetCount = c.contactCount = 2;
    [
      [2, 0],
      [5, 100],
    ].forEach(([id, e], i) => {
      [c.fleet[i * FLEET_STRIDE + FLEET.id], c.fleet[i * FLEET_STRIDE + FLEET.e], c.fleet[i * FLEET_STRIDE + FLEET.u]] = [id, e, 500];
      c.contact[i * CONTACT_STRIDE + CONTACT.id] = id;
    });
    c.contact[CONTACT.activity] = 3;
    c.contact[CONTACT_STRIDE + CONTACT.activity] = 2;
    const redraw = (id: number) => {
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, { kind: 'drone', id }));
      const n = w.finish();
      return [w.cell.getX(n - 2), w.cell.getX(n - 1)];
    };
    expect(redraw(2)).toEqual([droneCell('custody'), cellOf('selection')]);
    expect(redraw(5)).toEqual([droneCell('search'), cellOf('selection')]);
    // The fleet loop reads the same rows: each drone's mark carries its own row's activity and cell, never a row found by
    // its id (web fix round 1, M10: read by id, D2 would take D5's row and D5 a row past the count, idle).
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null));
    w.finish();
    const drone = (id: number) => {
      for (let i = 0; i < marks.count; i++) if (marks.kind[i] === MARK.drone && marks.a[i] === id) return [marks.state[i], marks.cell[i]];
      return null;
    };
    expect([drone(2), drone(5)]).toEqual([
      [3, droneCell('custody')],
      [2, droneCell('search')],
    ]);
  });

  test("a silent drone is drawn where the station last placed it: its state's silent cell, the friendly hue at the silent tone, flagged in its mark's `b` with its heartbeat age in `num`; a group of two or more flags each member grouped (OD22, U3)", () => {
    const tone = (color: string) => {
      const t = new THREE.Color(color);
      return [t.r, t.g, t.b].map((v) => Math.fround(v));
    };
    /** Fleet rows of (id, e, contact, group, fleet age), each last heard holding, drawn with `selection`. */
    const draw = (rows: [number, number, number, number, number][], selection: Selection | null = null) => {
      const c = newFrameCache();
      c.fleetCount = c.contactCount = rows.length;
      rows.forEach(([id, e, contact, group, age], i) => {
        const o = i * FLEET_STRIDE;
        [c.fleet[o + FLEET.id], c.fleet[o + FLEET.e], c.fleet[o + FLEET.u], c.fleet[o + FLEET.age]] = [id, e, 500, age];
        const k = i * CONTACT_STRIDE;
        [c.contact[k + CONTACT.id], c.contact[k + CONTACT.contact], c.contact[k + CONTACT.activity], c.contact[k + CONTACT.group]] = [id, contact, 3, group];
      });
      // The display frame's groups, gathered before any layer draws (`displayFrame`): `DRONE_GROUPED` reads them.
      collectGroups(c);
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, selection));
      const n = w.finish();
      const drone = (id: number) => {
        for (let i = 0; i < marks.count; i++) {
          if (marks.kind[i] !== MARK.drone || marks.a[i] !== id) continue;
          // Looking straight down no foot is drawn, so mark i is instance i.
          return { cell: marks.cell[i], tint: [0, 1, 2].map((j) => w.tint.getComponent(i, j)), b: marks.b[i], num: marks.num[i], at: [w.anchor.getX(i), w.anchor.getY(i), w.anchor.getZ(i)] };
        }
        return null;
      };
      const last = { cell: w.cell.getX(n - 2), tint: [0, 1, 2].map((j) => w.tint.getComponent(n - 2, j)) };
      return { drone, last };
    };
    const { heard, silent } = CONTACT_CODE;
    // Drone 1 heard, holding; drone 2 silent, last heard holding, alone in its group (2), heard 42 s ago.
    const one = draw([
      [1, 0, heard, 0, 1],
      [2, 100, silent, 2, 42],
    ]);
    expect(one.drone(1)).toMatchObject({ cell: droneCell('custody'), tint: tone(COLORS.friendly), b: 0 });
    expect(one.drone(2)).toMatchObject({ cell: droneCell('custody', true), tint: tone(COLORS.friendlySilent), b: DRONE_SILENT, num: 42 });
    // Held where the station last placed it: its fleet row's position.
    expect(one.drone(2)!.at.slice(0, 2)).toEqual([100, 500]);
    // A second silent row in group 2: both members grouped.
    const two = draw([
      [1, 0, heard, 0, 1],
      [2, 100, silent, 2, 42],
      [3, 200, silent, 2, 40],
    ]);
    expect([two.drone(1)!.b, two.drone(2)!.b, two.drone(3)!.b]).toEqual([0, DRONE_SILENT | DRONE_GROUPED, DRONE_SILENT | DRONE_GROUPED]);
    // Two silent drones each in a group of its own are not grouped.
    const apart = draw([
      [2, 100, silent, 2, 42],
      [3, 200, silent, 3, 40],
    ]);
    expect([apart.drone(2)!.b, apart.drone(3)!.b]).toEqual([DRONE_SILENT, DRONE_SILENT]);
    // The selected silent drone's redraw: the same cell and tint as its own symbol.
    expect(draw([[2, 100, silent, 2, 42]], { kind: 'drone', id: 2 }).last).toEqual({ cell: droneCell('custody', true), tint: tone(COLORS.friendlySilent) });
    expect(draw([[1, 0, heard, 0, 1]], { kind: 'drone', id: 1 }).last).toEqual({ cell: droneCell('custody'), tint: tone(COLORS.friendly) });
  });

  test("each labeled group's anchor: a mark that draws nothing, on the outline's top above its northmost drone at the view's scale (its badge's centre 13 px up, then the pad), carrying its label, size, newest heartbeat and that drone, the member its label tries first (Task 16); none for a one-drone group; never picked (U4; Task 12c)", () => {
    // Drone 1 heard; drones 5 and 7 silent in group 5 (heard 42 s and 40 s ago), 7 the northmost; drone 8 silent alone. The
    // group's label (5) is not its size (2), so a mark that swapped them would read wrong.
    const c = newFrameCache();
    const rows: [number, number, number, number, number, number][] = [
      [1, 0, 0, CONTACT_CODE.heard, 0, 1],
      [5, 100, 0, CONTACT_CODE.silent, 5, 42],
      [7, 200, 50, CONTACT_CODE.silent, 5, 40],
      [8, -200, 100, CONTACT_CODE.silent, 8, 30],
    ];
    c.fleetCount = c.contactCount = rows.length;
    rows.forEach(([id, e, n, contact, group, age], i) => {
      c.fleet.set([id, e, n, 500, age], i * FLEET_STRIDE);
      c.contact.set([id, contact, 3, -1, -1, 0, group], i * CONTACT_STRIDE);
    });
    collectGroups(c);
    const s = newSymbolScratch();
    // 2 m per CSS px: the badge disc's top, 13 + 16 px above its drone, is 58 m. Straight down on 1 m per px, north up the
    // screen, so 58 px above drone 7.
    s.mpp = 2;
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    writeSymbols(w, c, s, { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null));
    // The station and four drones drawn; one anchor more among the marks, with no instance of its own.
    expect([w.finish(), marks.count, count(MARK.group)]).toEqual([5, 6, 1]);
    const g = markOf(MARK.group);
    expect([marks.a[g], marks.b[g], marks.value[g], marks.cell[g], marks.state[g], marks.num[g]]).toEqual([5, 2, 40, cellOf('group-anchor'), 0, 7]);
    expect([marks.x[g], marks.y[g], marks.visible[g]]).toEqual([600, 300 - 50 - 2 * (13 + 16), 1]);
    // After the fleet, before the lost marks: the last drone's mark is just before it.
    expect(marks.kind[g - 1]).toBe(MARK.drone);
    // Never clicked: neither picked by nearness nor drawn under the pointer.
    expect([pick(marks, marks.x[g], marks.y[g], 14), pickUnder(marks, marks.x[g], marks.y[g])]).toEqual([-1, -1]);
  });

  test("on a turned map a group's anchor stands up the screen from its screen-topmost member, as its badge does, not toward north (Task 12c; review M-3)", () => {
    // Drones 5 and 7 silent in group 5, 7 the northmost, as above.
    const c = newFrameCache();
    const rows: [number, number, number, number, number, number][] = [
      [5, 100, 0, CONTACT_CODE.silent, 5, 42],
      [7, 200, 50, CONTACT_CODE.silent, 5, 40],
    ];
    c.fleetCount = c.contactCount = rows.length;
    rows.forEach(([id, e, n, contact, group, age], i) => {
      c.fleet.set([id, e, n, 500, age], i * FLEET_STRIDE);
      c.contact.set([id, contact, 3, -1, -1, 0, group], i * CONTACT_STRIDE);
    });
    collectGroups(c);
    const [width, height] = [800, 600];
    // The member each turn puts highest on screen: drone 7 north up and at −2.4; with north to the right (π/2), drone 5, the
    // western, though drone 7 is still the northmost.
    for (const [azimuth, top, other] of [[0, 7, 5], [Math.PI / 2, 5, 7], [-2.4, 7, 5]] as const) {
      // The app's map camera at 2 m per px over the origin, turned: north on screen `azimuth` clockwise from up.
      const { ortho, persp } = stageCameras();
      frameStage(ortho, persp, width, height);
      const pose = newPose();
      Object.assign(pose, { target: [0, 500, 0], distance: MAP_HEIGHT_M, polar: TOP_DOWN, azimuth });
      placeMap(ortho, pose, 2);
      ortho.updateMatrixWorld();
      const s = newSymbolScratch();
      s.mpp = 2;
      s.azimuth = azimuth;
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(ortho, width, height);
      writeSymbols(w, c, s, { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null));
      w.finish();
      const g = markOf(MARK.group);
      const droneMark = (id: number) => Array.from(marks.kind.subarray(0, marks.count)).findIndex((k, i) => k === MARK.drone && marks.a[i] === id);
      const [d, o] = [droneMark(top), droneMark(other)];
      expect(marks.y[d], `azimuth ${azimuth}`).toBeLessThan(marks.y[o]);
      // 13 + 16 px straight up the screen from the screen-topmost member, whatever the turn.
      expect(marks.x[g] - marks.x[d], `azimuth ${azimuth}`).toBeCloseTo(0, 2);
      expect(marks.y[g] - marks.y[d], `azimuth ${azimuth}`).toBeCloseTo(-(13 + 16), 2);
    }
    // The layer hands the writer the view's scale and turn each frame (comments aside).
    const layer = readFileSync(new URL('./Symbols.tsx', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(layer).toMatch(/res\.scratch\.mpp = view\.mpp;\s*res\.scratch\.azimuth = view\.azimuth;/);
  });

  test("a group's anchor stands above its northmost member inside the visible stage; with none inside, above its northmost overall, off the stage as before (design batch Q6)", () => {
    // Group 5: drones 5 (e 100, n 0), 7 (e 200, n 50, the northmost) and 3 (e −150, n −20, the southmost), silent; drone 1 heard, further north
    // still, and drone 8 silent alone, north too: neither is a member. Straight down at 1 m per px, the stage's centre at the
    // origin: drone 7 at (600, 250) px, drone 5 at (500, 300), drone 3 at (250, 320).
    const c = newFrameCache();
    const rows: [number, number, number, number, number, number][] = [
      [1, 120, 200, CONTACT_CODE.heard, 0, 1],
      [3, -150, -20, CONTACT_CODE.silent, 5, 41],
      [5, 100, 0, CONTACT_CODE.silent, 5, 42],
      [7, 200, 50, CONTACT_CODE.silent, 5, 40],
      [8, 150, 150, CONTACT_CODE.silent, 8, 30],
    ];
    c.fleetCount = c.contactCount = rows.length;
    rows.forEach(([id, e, n, contact, group, age], i) => {
      c.fleet.set([id, e, n, 500, age], i * FLEET_STRIDE);
      c.contact.set([id, contact, 3, -1, -1, 0, group], i * CONTACT_STRIDE);
    });
    collectGroups(c);
    const s = newSymbolScratch();
    // 2 m per CSS px: the badge disc's top, 13 + 16 px above its member, is 58 m, 58 px above it here (Task 12c).
    s.mpp = 2;
    const anchorWith = (stage: { left: number; top: number; right: number; bottom: number }) => {
      s.stage = stage;
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, s, { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null));
      const g = markOf(MARK.group);
      return [marks.a[g], marks.x[g], marks.y[g], marks.num[g]];
    };
    // The whole canvas visible: above drone 7, as the northmost member, which the mark names (0 for none: Task 16).
    expect(anchorWith({ left: 0, top: 0, right: 800, bottom: 600 })).toEqual([5, 600, 250 - 58, 7]);
    // A panel docked over the right of the canvas, drone 7 under it: above drone 5, the northmost member still in sight
    // (drone 3 is south of it). Inside means inside: drone 7 10 px past the stage's edge, under the panel, is out of sight.
    expect(anchorWith({ left: 0, top: 0, right: 550, bottom: 600 })).toEqual([5, 500, 300 - 58, 5]);
    expect(anchorWith({ left: 0, top: 0, right: 590, bottom: 600 })).toEqual([5, 500, 300 - 58, 5]);
    // Drone 5 under a panel at the left too: drone 3 is the one member in sight.
    expect(anchorWith({ left: 200, top: 0, right: 300, bottom: 600 })).toEqual([5, 250, 320 - 58, 3]);
    // None in sight: above the northmost overall, drone 7, as before (off the stage, and unlabeled), naming no member.
    expect(anchorWith({ left: 650, top: 0, right: 800, bottom: 600 })).toEqual([5, 600, 250 - 58, 0]);
    // The next frame, the same scratch: every member in sight again, and the anchor back on drone 7.
    expect(anchorWith({ left: 0, top: 0, right: 800, bottom: 600 })).toEqual([5, 600, 250 - 58, 7]);
  });

  test("a member counts for its group's anchor only at least the label's lift below the stage's top, so the label above it stays on the stage; the anchor's member is the screen-topmost, not the northmost (Task 12c ruling (1), review M-3)", () => {
    // Q6's group: drones 3 (e −150, n −20), 5 (e 100, n 0) and 7 (e 200, n 50); drone 1 heard and drone 8 alone, no members.
    const c = newFrameCache();
    const rows: [number, number, number, number, number, number][] = [
      [1, 120, 200, CONTACT_CODE.heard, 0, 1],
      [3, -150, -20, CONTACT_CODE.silent, 5, 41],
      [5, 100, 0, CONTACT_CODE.silent, 5, 42],
      [7, 200, 50, CONTACT_CODE.silent, 5, 40],
      [8, 150, 150, CONTACT_CODE.silent, 8, 30],
    ];
    c.fleetCount = c.contactCount = rows.length;
    rows.forEach(([id, e, n, contact, group, age], i) => {
      c.fleet.set([id, e, n, 500, age], i * FLEET_STRIDE);
      c.contact.set([id, contact, 3, -1, -1, 0, group], i * CONTACT_STRIDE);
    });
    collectGroups(c);
    const s = newSymbolScratch();
    // 1 m per CSS px, as the camera: the lift is 13 + 16 = 29 px.
    s.mpp = 1;
    const anchorWith = (stage: { left: number; top: number; right: number; bottom: number }, cam: THREE.Camera = camera(false)) => {
      s.stage = stage;
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(cam, 800, 600);
      writeSymbols(w, c, s, { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null));
      const g = markOf(MARK.group);
      return [marks.a[g], marks.x[g], marks.y[g]];
    };
    // Straight down, north up: drone 7 at (600, 250), drone 5 at (500, 300). The stage's top at 222 leaves drone 7 28 px down,
    // under the lift, so the anchor stands above drone 5; at 221 drone 7 is 29 px down, which counts, and the anchor stands on
    // the stage's top edge above it.
    expect(anchorWith({ left: 0, top: 222, right: 800, bottom: 600 })).toEqual([5, 500, 300 - 29]);
    expect(anchorWith({ left: 0, top: 221, right: 800, bottom: 600 })).toEqual([5, 600, 221]);
    // A turned map, north to the right (azimuth π/2): up the screen is west, so drone 3, the westernmost, stands highest at
    // (380, 150), though drone 7 is the northmost; the anchor stands 29 px up the screen from drone 3.
    s.azimuth = Math.PI / 2;
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, 800, 600);
    const pose = newPose();
    Object.assign(pose, { target: [0, 500, 0], distance: MAP_HEIGHT_M, polar: TOP_DOWN, azimuth: Math.PI / 2 });
    placeMap(ortho, pose, 1);
    ortho.updateMatrixWorld();
    const [a, x, y] = anchorWith({ left: 0, top: 0, right: 800, bottom: 600 }, ortho);
    expect(a).toBe(5);
    expect(x).toBeCloseTo(380, 2);
    expect(y).toBeCloseTo(150 - 29, 2);
  });

  test("a drone ghost's mark carries its drone's grouped flag in `b`, so its label follows the drone's (design batch Q9)", () => {
    const c = newFrameCache();
    // Drones 1–4 true along the east axis; 1 heard, 2 and 3 silent in group 2, 4 silent alone; drone 5 never heard.
    c.droneCount = 5;
    for (let d = 0; d < 5; d++) c.drones.set([100 * d, 0, 400, 0, 0, 2], d * 6);
    const rows: [number, number, number][] = [
      [1, CONTACT_CODE.heard, 0],
      [2, CONTACT_CODE.silent, 2],
      [3, CONTACT_CODE.silent, 2],
      [4, CONTACT_CODE.silent, 4],
    ];
    c.fleetCount = c.contactCount = rows.length;
    rows.forEach(([id, contact, group], i) => {
      c.fleet.set([id, 0, 0, 400, 40], i * FLEET_STRIDE);
      c.contact.set([id, contact, 3, -1, -1, 0, group], i * CONTACT_STRIDE);
    });
    c.mesh[MESH.longestSilent] = 40;
    collectGroups(c);
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null));
    const ghosts = Array.from({ length: marks.count }, (_, i) => i).filter((i) => marks.kind[i] === MARK.droneGhost);
    expect(ghosts.map((i) => [marks.a[i], marks.b[i], marks.state[i]])).toEqual([
      [2, DRONE_GROUPED, 0],
      [3, DRONE_GROUPED, 0],
      [4, 0, 0],
      [5, 0, 0],
    ]);
  });

  test("a silent drone's foot takes the silent tone, as its symbol does; a heard drone's the friendly blue (design batch Q7)", () => {
    const c = newFrameCache();
    // Drone 1 heard and drone 2 silent, both 500 m above the ground: side on, their stalks are long enough for a foot.
    c.fleetCount = c.contactCount = 2;
    [1, 2].forEach((id, i) => {
      c.fleet.set([id, 100 * i, 0, 500, 1], i * FLEET_STRIDE);
      c.fleetGround[i] = 0;
      c.contact.set([id, i === 1 ? CONTACT_CODE.silent : CONTACT_CODE.heard, 3, -1, -1, 0, i === 1 ? id : 0], i * CONTACT_STRIDE);
    });
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(true), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null));
    const n = w.finish();
    const feet = Array.from({ length: n }, (_, i) => i).filter((i) => w.cell.getX(i) === cellOf('foot'));
    const tint = (i: number) => [0, 1, 2].map((j) => w.tint.getComponent(i, j));
    const tone = (color: string) => {
      const t = new THREE.Color(color);
      return [t.r, t.g, t.b].map((v) => Math.fround(v));
    };
    expect(feet.map((i) => [w.anchor.getX(i), tint(i)])).toEqual([
      [0, tone(COLORS.friendly)],
      [100, tone(COLORS.friendlySilent)],
    ]);
  });

  test('no ghost where the display frame holds no vehicles: every lens but Truth', () => {
    const c = newFrameCache();
    c.vehicleCount = 0;
    // Stale rows past the count, one held and one not: neither is drawn.
    c.vehicles.set([100, 200, 30, 0, 1, 1, 400, 250, 35, 0, -1, -1]);
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null));
    const n = w.finish();
    expect(count(MARK.ghost)).toBe(0);
    expect(Array.from({ length: n }, (_, i) => w.cell.getX(i)).filter((x) => x === cellOf('ghost') || x === cellOf('ghost-untracked'))).toEqual([]);
  });

  test("Truth's drone ghosts (U1): each drone the station does not hear, silent or never heard, hollow in the truth gray at its true position, after the tracked vehicles' ghosts and beneath the picture; none for a heard drone, none in Picture", () => {
    const c = newFrameCache();
    // Drones 1–3 true at (10, 0), (500, 500), (900, 0); the station holds 1 heard at (12, 0) and 2 silent at (300, 300); 3 never heard.
    c.drones.set([10, 0, 400, 0, 0, 3, 500, 500, 400, 0, 0, 3, 900, 0, 400, 0, 0, 2]);
    c.droneCount = 3;
    c.fleet.set([1, 12, 0, 400, 0.2, 2, 300, 300, 400, 42]);
    c.fleetCount = 2;
    c.contact.set([1, 0, 3, -1, -1, 1, 0, 0, 2, 1, 3, -1, -1, 1, 2, 0]);
    c.contactCount = 2;
    // MESH counts a drone silent (42 s), so a drone with no CONTACT row is shown never heard (`namesNeverHeard`; OD28, L-15).
    c.mesh.set([1, 3, 1, 42, 0]);
    // And two vehicles: 0 held by track 1.1 (off the stage), 1 by none.
    c.trackCount = 1;
    [c.tracks[TRACK.origin], c.tracks[TRACK.seq], c.tracks[TRACK.e]] = [1, 1, 2000];
    c.vehicleCount = 2;
    c.vehicles.set([100, 200, 30, 0, 1, 1, 400, 250, 35, 0, -1, -1]);
    const truth = new THREE.Color(COLORS.truth);
    const draw = (selection: Selection | null = null) => {
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, selection));
      w.finish();
      // Looking straight down no foot is drawn, so mark i is instance i.
      return Array.from({ length: marks.count }, (_, i) => i)
        .filter((i) => marks.kind[i] === MARK.droneGhost)
        .map((i) => ({ i, id: marks.a[i], state: marks.state[i], cell: w.cell.getX(i), alpha: w.alpha.getX(i), at: [w.anchor.getX(i), w.anchor.getY(i), w.anchor.getZ(i) + 0], tint: [0, 1, 2].map((j) => w.tint.getComponent(i, j)) }));
    };
    const ghosts = draw();
    expect(ghosts.map((g) => [g.id, g.state, g.cell, g.alpha, g.at])).toEqual([
      [2, 0, cellOf('drone-ghost'), 1, [500, 400, -500]],
      [3, 0, cellOf('drone-ghost'), 1, [900, 400, 0]],
    ]);
    for (const g of ghosts) g.tint.forEach((ch, j) => expect(ch).toBeCloseTo([truth.r, truth.g, truth.b][j], 6));
    // Straight after the tracked vehicle's ghost, the first mark, and before the station: beneath every picture symbol.
    expect([marks.kind[0], ghosts.map((g) => g.i), marks.kind[3]]).toEqual([MARK.ghost, [1, 2], MARK.station]);
    // Dimmed by the selection as the drone's own symbol is: drone 2 selected, its ghost full and drone 3's dimmed.
    expect(draw({ kind: 'drone', id: 2 }).map((g) => [g.id, g.alpha])).toEqual([
      [2, 1],
      [3, Math.fround(DIM)],
    ]);
    // Picture keeps no drone layer (`displayFrame`): none.
    c.droneCount = 0;
    expect(draw()).toEqual([]);
    // By the drone's id, never its row: drone 1 never heard, 2 heard and 3 silent in fleet rows 0 and 1, so ghosts for 1 and 3.
    c.droneCount = 3;
    c.fleet.set([2, 500, 500, 400, 0.2, 3, 300, 300, 400, 42]);
    c.contact.set([2, 0, 3, -1, -1, 1, 0, 0, 3, 1, 3, -1, -1, 1, 3, 0]);
    expect(draw().map((g) => g.id)).toEqual([1, 3]);
    // Never picked, nor drawn under the pointer: a click on drone 1's ghost, on the stage, selects nothing.
    const k = markOf(MARK.droneGhost);
    expect([marks.a[k], marks.visible[k]]).toEqual([1, 1]);
    expect([pick(marks, marks.x[k], marks.y[k], 14), pickUnder(marks, marks.x[k], marks.y[k])]).toEqual([-1, -1]);
    // Before MESH counts any drone silent (a run's first seconds), a drone with no CONTACT row is merely not heard yet: no
    // ghost for drone 1, as the Drones list names none never heard (`listedNeverHeard`); silent drone 3 keeps its ghost.
    c.mesh[MESH.longestSilent] = 0;
    expect(draw().map((g) => g.id)).toEqual([3]);
  });

  test("the drone ghosts read each frame's own CONTACT rows: one scratch over frames, as the component keeps it, never an earlier frame's nor a row past the count; the last id, MAX_DRONES, read as any other (U1)", () => {
    const c = newFrameCache();
    c.droneCount = 3;
    c.mesh[MESH.longestSilent] = 42;
    const s = newSymbolScratch();
    const ghosts = () => {
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, s, { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null));
      w.finish();
      return Array.from({ length: marks.count }, (_, i) => i).filter((i) => marks.kind[i] === MARK.droneGhost).map((i) => marks.a[i]);
    };
    const { heard, silent } = CONTACT_CODE;
    /** The frame's fleet and CONTACT rows, (id, contact) each; rows past the new count keep what they held (pooled). */
    const rows = (list: [number, number][]) => {
      c.contactCount = c.fleetCount = list.length;
      list.forEach(([id, contact], i) => {
        c.fleet.set([id, 0, 0, 400, 1], i * FLEET_STRIDE);
        c.contact.set([id, contact, 3, -1, -1, 0, contact === silent ? id : 0], i * CONTACT_STRIDE);
      });
    };
    rows([[1, heard], [2, heard], [3, heard]]);
    expect(ghosts()).toEqual([]);
    // The next frame, the same scratch: drone 2 falls silent, and its ghost shows.
    rows([[1, heard], [2, silent], [3, heard]]);
    expect(ghosts()).toEqual([2]);
    // A seek back to before drone 3 was first heard: no row of its own, so never heard, and its ghost shows; its heard row of
    // the frame before stays in the buffer past the count, and answers nothing.
    rows([[1, heard], [2, silent]]);
    expect([c.contact[2 * CONTACT_STRIDE + CONTACT.id], c.contact[2 * CONTACT_STRIDE + CONTACT.contact]]).toEqual([3, heard]);
    expect(ghosts()).toEqual([2, 3]);
    // The last id, `MAX_DRONES`: heard, no ghost; silent, its ghost.
    c.droneCount = MAX_DRONES;
    rows(Array.from({ length: MAX_DRONES }, (_, i): [number, number] => [i + 1, heard]));
    expect(ghosts()).toEqual([]);
    c.contact[(MAX_DRONES - 1) * CONTACT_STRIDE + CONTACT.contact] = silent;
    expect(ghosts()).toEqual([MAX_DRONES]);
  });

  test("marks carry the labels' data: a track's held and high flags and age, a drone's activity and height above ground", () => {
    const c = newFrameCache();
    c.contactCount = 2;
    c.fleetCount = 2;
    for (let i = 0; i < 2; i++) {
      const o = i * FLEET_STRIDE;
      c.fleet[o + FLEET.id] = i + 1;
      c.fleet[o + FLEET.u] = 400;
      c.fleetGround[i] = 90 + i;
      c.fleetAgl[i] = 310 - i;
    }
    // Each fleet row's state is its CONTACT row's: drone 1 last heard in custody, drone 2 searching.
    c.contact[CONTACT.activity] = 3;
    c.contact[CONTACT_STRIDE + CONTACT.activity] = 2;
    c.trackCount = 2;
    for (let i = 0; i < 2; i++) {
      const o = i * TRACK_STRIDE;
      c.tracks[o + TRACK.origin] = 1;
      c.tracks[o + TRACK.seq] = i + 1;
      c.tracks[o + TRACK.age] = 3 + 10 * i;
      c.tracks[o + TRACK.high] = i;
      c.tracks[o + TRACK.number] = 39 + i;
    }
    // Drone 1 holds track 1.1.
    c.links = new Float32Array([1, 1, 1, 0]);
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null));
    w.finish();
    const at = (kind: number, a: number, b = 0) => {
      for (let i = 0; i < marks.count; i++) if (marks.kind[i] === kind && marks.a[i] === a && marks.b[i] === b) return i;
      return -1;
    };
    const t1 = at(MARK.track, 1, 1);
    const t2 = at(MARK.track, 1, 2);
    expect([marks.state[t1], marks.value[t1], marks.cell[t1]]).toEqual([TRACK_HELD, 3, trackCell({ held: true, high: false, mark: false })]);
    // Unheld, it carries the attention mark at once (F44), and its flags say so.
    expect([marks.state[t2], marks.value[t2], marks.cell[t2]]).toEqual([TRACK_HIGH | TRACK_MARK, 13, trackCell({ held: false, high: true, mark: true })]);
    // Each track's station number, which names its label (F38); every other mark carries none.
    expect([marks.num[t1], marks.num[t2]]).toEqual([39, 40]);
    const d1 = at(MARK.drone, 1);
    const d2 = at(MARK.drone, 2);
    expect([marks.state[d1], marks.value[d1], marks.cell[d1]]).toEqual([3, 310, droneCell('custody')]);
    expect([marks.state[d2], marks.value[d2], marks.cell[d2]]).toEqual([2, 309, droneCell('search')]);
    expect(marks.cell[at(MARK.station, 0)]).toBe(cellOf('ground-station'));
    expect([marks.num[d1], marks.num[d2], marks.num[at(MARK.station, 0)]]).toEqual([0, 0, 0]);
  });

  test("the ground station shows its mast once it is up, by the display frame's MESH antenna: the mast cell, its mark's value the mast's height; never below the height, never without a mast (U12; S5)", () => {
    // The scenario's `mast: { height_m: 90, up_at_s: 481 }`: the station's anchor carries 90 (`Symbols`' memo), or null
    // without a mast.
    const c = newFrameCache();
    const station = (antenna: number, mastM: number | null) => {
      c.mesh[MESH.antenna] = antenna;
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM }, focusOn(c, null));
      const drawn = w.finish();
      const k = markOf(MARK.station);
      // The station's one instance, the only one drawn here, in the cell its mark records.
      return [drawn, SYMBOLS[w.cell.getX(0)].name, SYMBOLS[marks.cell[k]].name, marks.value[k]];
    };
    expect(station(2, 90)).toEqual([1, 'ground-station', 'ground-station', 0]);
    expect(station(90, 90)).toEqual([1, 'ground-station-mast', 'ground-station-mast', 90]);
    // Under View as the display frame's MESH row is zeros (`displayFrame`): no mast there.
    expect(station(0, 90)).toEqual([1, 'ground-station', 'ground-station', 0]);
    // No mast in the scenario: the plain station at any antenna height.
    for (const antenna of [0, 2, 90, 200]) expect(station(antenna, null), `antenna ${antenna} m`).toEqual([1, 'ground-station', 'ground-station', 0]);
  });

  test("the station's anchor carries the scenario's mast height, null without a mast, and stands on the terrain under the station (U12)", () => {
    // A flat 3 × 3 tile, 100 m a cell, 500 m high everywhere.
    const header = { format: 'skein-terrain-1', name: 'flat', cols: 3, rows: 3, cell_m: 100, height_scale_m: 1, height_offset_m: 0, heights: '' };
    const terrain = { header, heights: new Uint16Array(9).fill(500), url: '' };
    const scenario = (mast?: { height_m: number; up_at_s: number }) => ({ ground_station: { e: 120, n: 80 }, ...(mast ? { mast } : {}) }) as SessionInfo['scenario'];
    expect(stationAnchor({ scenario: scenario({ height_m: 90, up_at_s: 481 }), terrain })).toEqual({ x: 120, y: 500 + LIFT_M, z: -80, mastM: 90 });
    expect(stationAnchor({ scenario: scenario(), terrain }).mastM).toBeNull();
    // A height float32 cannot hold (fix round m-2): MESH's antenna, a float32 from the engine, reads 90.1 as
    // `Math.fround(90.1)`, under the f64 90.1, so the anchor carries the float32 height and the mast stands up at it.
    const odd = stationAnchor({ scenario: scenario({ height_m: 90.1, up_at_s: 0 }), terrain });
    expect([Math.fround(90.1) < 90.1, odd.mastM]).toEqual([true, Math.fround(90.1)]);
    const c = newFrameCache();
    c.mesh[MESH.antenna] = 90.1;
    expect(c.mesh[MESH.antenna]).toBe(Math.fround(90.1));
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    writeSymbols(w, c, newSymbolScratch(), { ...odd, x: 0, y: 0, z: 0 }, focusOn(c, null));
    w.finish();
    const k = markOf(MARK.station);
    expect([SYMBOLS[w.cell.getX(0)].name, marks.value[k]]).toEqual(['ground-station-mast', Math.fround(90.1)]);
  });

  test("a list row's hover rings its entity in the control neutral, and adds nothing to the selection's own ring (R8)", () => {
    const c = fullFrame();
    const s = newSymbolScratch();
    const run = (selection: Selection | null, hover: Selection | null) => {
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, s, { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, selection), hover);
      return w;
    };
    const none = run(null, null).finish();
    const w = run(null, { kind: 'drone', id: 7 });
    expect(w.finish()).toBe(none + 1);
    expect([w.cell.getX(none), w.tint.getX(none)]).toEqual([cellOf('selection'), Math.fround(s.control.r)]);
    expect(run({ kind: 'drone', id: 7 }, { kind: 'drone', id: 7 }).finish()).toBe(none + 2);
  });

  test('a hovered vehicle not in the picture is ringed at its ghost in Truth, and nowhere in Picture, which draws no ghost (E9; M1.5b m-9)', () => {
    const s = newSymbolScratch();
    const run = (c: FrameCache, hover: Hover | null) => {
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, s, { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null), hover);
      return w;
    };
    const truth = fullFrame();
    expect(truth.vehicleCount).toBeGreaterThan(2);
    const none = run(truth, null).finish();
    const w = run(truth, { kind: 'vehicle', v: 2 });
    expect(w.finish()).toBe(none + 1);
    // The ring in the control neutral, where the ghost stands: its east, lifted as its symbol is.
    expect([w.cell.getX(none), w.tint.getX(none)]).toEqual([cellOf('selection'), Math.fround(s.control.r)]);
    expect([w.anchor.getX(none), w.anchor.getY(none), w.anchor.getZ(none) + 0]).toEqual([2, LIFT_M, 0]);
    // A vehicle the frame holds not (past its count) rings nothing; nor does any in Picture, whose frame holds no vehicle.
    expect(run(truth, { kind: 'vehicle', v: truth.vehicleCount }).finish()).toBe(none);
    const picture = { ...fullFrame(), vehicleCount: 0 };
    expect(run(picture, { kind: 'vehicle', v: 2 }).finish()).toBe(run(picture, null).finish());
    // An area's hover is no symbol: its outline brightens on the map instead (`Areas`).
    expect(run(truth, { kind: 'area', i: 0 }).finish()).toBe(none);
  });

  test('a drone a jump names pulses once: a friendly ring growing and fading, and none once the pulse is over (F34)', () => {
    const c = fullFrame();
    const s = newSymbolScratch();
    const run = (phase: number, named: number[] = [3, 4]) => {
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, s, { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null), null, named, phase);
      return w;
    };
    const none = run(1).finish();
    const drawn = sceneStats.pulsesDrawn;
    const w = run(0.5);
    expect(w.finish()).toBe(none + 2);
    // Halfway: 1.4 × the symbol's box, at half strength, in the friendly blue; unrecorded in the marks (no pick, no label).
    expect([w.cell.getX(none), w.size.getX(none), w.alpha.getX(none), w.tint.getX(none)]).toEqual([cellOf('selection'), Math.fround(BOX_PX * 1.4), 0.5, Math.fround(s.friendly.r)]);
    expect([w.anchor.getX(none), w.anchor.getY(none)]).toEqual([2, 500]);
    // At its start the ring is the symbol's own size at full strength; every ring drawn is counted, never reset.
    const start = run(0);
    expect([start.size.getX(none), start.alpha.getX(none)]).toEqual([BOX_PX, 1]);
    expect(sceneStats.pulsesDrawn - drawn).toBe(4);
    // A drone the frame does not hold (under View as, any but the viewed one) draws none.
    expect(run(0.5, [3, MAX_DRONES + 5]).finish()).toBe(none + 1);
    expect(run(0.5, []).finish()).toBe(none);
    // Unrecorded, on a frame far from the marks' capacity, where a recorded ring would show (review m3).
    const small = newFrameCache();
    small.contactCount = 2;
    small.fleetCount = 2;
    for (let i = 0; i < 2; i++) small.fleet[i * FLEET_STRIDE + FLEET.id] = i + 1;
    const marked = (phase: number) => {
      const v = new SymbolWriter(SYMBOL_CAPACITY, marks);
      v.begin(camera(false), 800, 600);
      writeSymbols(v, small, s, { x: 0, y: 0, z: 0, mastM: null }, focusOn(small, null), null, [1, 2], phase);
      return [v.finish(), marks.count];
    };
    const [count1, marks1] = marked(1);
    expect(marked(0.5)).toEqual([count1 + 2, marks1]);
  });

  test('draws no foot where the stalk is too short on screen: looking straight down it has no length', () => {
    const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
    w.begin(camera(false), 800, 600);
    const c = fullFrame();
    writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, null));
    expect(w.finish()).toBe(MAX_VEHICLES + 1 + MAX_TRACKS + MAX_DRONES);
    for (let i = 0; i < w.count; i++) expect(w.cell.getX(i)).not.toBe(cellOf('foot'));
  });
  test('with a selection, what it does not relate to is drawn at 40 % in the same frame; it and its relations at full strength', () => {
    const c = newFrameCache();
    c.contactCount = 3;
    c.fleetCount = 3;
    for (let i = 0; i < 3; i++) {
      c.fleet[i * FLEET_STRIDE + FLEET.id] = i + 1;
      c.fleet[i * FLEET_STRIDE + FLEET.e] = 100 * i;
      c.fleet[i * FLEET_STRIDE + FLEET.u] = 400;
      c.fleet[i * FLEET_STRIDE + FLEET.n] = 50;
      c.contact[i * CONTACT_STRIDE + CONTACT.activity] = 3;
    }
    c.trackCount = 2;
    for (let i = 0; i < 2; i++) {
      c.tracks[i * TRACK_STRIDE + TRACK.origin] = 1;
      c.tracks[i * TRACK_STRIDE + TRACK.seq] = i + 1;
      c.tracks[i * TRACK_STRIDE + TRACK.e] = 100 * i;
      c.tracks[i * TRACK_STRIDE + TRACK.number] = 11 + i;
    }
    // Drone 1 holds track 1.1 (T011), drone 2 hands it over; drone 3 holds track 1.2 (T012).
    c.links = new Float32Array([1, 1, 1, 0, 2, 1, 1, 1, 3, 1, 2, 0]);
    /** Each marked symbol's opacity. Looking straight down no foot is drawn, so symbol k is mark k. */
    const alphas = (selection: Selection | null) => {
      const w = new SymbolWriter(SYMBOL_CAPACITY, marks);
      w.begin(camera(false), 800, 600);
      writeSymbols(w, c, newSymbolScratch(), { x: 0, y: 0, z: 0, mastM: null }, focusOn(c, selection));
      w.finish();
      const out: Record<string, number> = {};
      for (let i = 0; i < marks.count; i++) {
        const kind = marks.kind[i];
        const name = kind === MARK.station ? 'station' : kind === MARK.drone ? `D${marks.a[i]}` : numberName(marks.num[i]);
        out[name] = w.alpha.getX(i);
      }
      return out;
    };
    // The alpha attribute holds 32-bit floats.
    const dim = Math.fround(DIM);
    expect(alphas(null)).toEqual({ station: 1, T011: 1, T012: 1, D1: 1, D2: 1, D3: 1 });
    expect(alphas({ kind: 'drone', id: 1 })).toEqual({ station: dim, T011: 1, T012: dim, D1: 1, D2: dim, D3: dim });
    // A selected track: every drone linked to it, the one handing over included.
    expect(alphas({ kind: 'track', origin: 1, seq: 1 })).toEqual({ station: dim, T011: 1, T012: dim, D1: 1, D2: 1, D3: dim });
  });
});


test('poisoned source truth never writes a source sprite in Picture or View as, including after Truth', () => {
  const c = newFrameCache(), s = newSymbolScratch(), w = new SymbolWriter(SYMBOL_CAPACITY, marks);
  c.tick = 100;
  s.sources = { tick: 100, grid: { cols: 2, rows: 2, cell_m: 500 }, jammers: [{ id: 999, site: { e: 0, n: 0 }, pos: { e: 0, n: 0, u: 0 }, power_w: 10, active: true, footprint: [0] }] };
  for (const lens of ['truth', 'picture', 'view', 'truth', 'picture'] as const) {
    c.lens = lens;
    w.begin(camera(true), 800, 600);
    writeSymbols(w, c, s, { x: 0, y: 0, z: 0, mastM: null }, newFocus());
    w.finish();
    const cells = Array.from({ length: w.count }, (_, i) => w.cell.getX(i));
    expect(cells.filter((cell) => cell === cellOf('jammer-ghost')).length).toBe(lens === 'truth' ? 1 : 0);
    expect(count(MARK.jammer)).toBe(lens === 'truth' ? 1 : 0);
    expect(sceneStats.sourceMarkers).toBe(lens === 'truth' ? 1 : 0);
  }
});

test('a deaf drone that has never heard the station carries no clock; one that has counts from that tick', () => {
  const c = newFrameCache(), w = new SymbolWriter(SYMBOL_CAPACITY, marks), scratch = newSymbolScratch();
  c.tick = 200; c.fleetCount = 1; c.contactCount = 1;
  c.fleet.set([1, 0, 0, 250, 0]);
  c.contact.set([1, 0, 2, -1, -1, 0, 0]);
  const clockFor = (heard: number | null) => {
    c.radioNodes = [{ id: 1, noise_dbm: -80, jammed: false, deaf: true, heard_station: heard, measured_tick: 199, window_start_tick: 179, neighbors: [] }];
    w.begin(camera(true), 800, 600);
    writeSymbols(w, c, scratch, { x: 0, y: 0, z: 0, mastM: null }, newFocus());
    return marks.num[Array.from(marks.kind.subarray(0, marks.count)).indexOf(MARK.drone)];
  };
  expect(clockFor(null)).toBeNaN();
  expect(clockFor(100)).toBeCloseTo((200 - 100) / c.tickHz, 6);
});

test('all drone activities retain their frame with the degraded NE badge; only a sole heard custodian gets amber', () => {
  const c = newFrameCache(), w = new SymbolWriter(SYMBOL_CAPACITY, marks), scratch = newSymbolScratch();
  c.tick = 200; c.fleetCount = 1; c.contactCount = 1;
  c.fleet.set([1, 0, 0, 250, 0]);
  c.radioNodes = [{ id: 1, noise_dbm: -80, jammed: true, deaf: false, heard_station: 199, measured_tick: 199, window_start_tick: 179, neighbors: [] }];
  for (const [activity, name] of [[2, 'search'], [3, 'custody'], [4, 'handover'], [0, 'idle']] as const) {
    c.contact.set([1, 0, activity, -1, -1, 0, 0]);
    for (const sole of [true, false]) {
      c.links = new Float32Array(sole ? [1, 5, 2, 0] : [1, 5, 2, 0, 2, 5, 2, 0]);
      w.begin(camera(true), 800, 600);
      writeSymbols(w, c, scratch, { x: 0, y: 0, z: 0, mastM: null }, newFocus());
      const row = Array.from(marks.kind.subarray(0, marks.count)).indexOf(MARK.drone);
      expect(marks.cell[row]).toBe(droneCell(name, false, sole ? 'attention' : 'plain'));
    }
  }
});
