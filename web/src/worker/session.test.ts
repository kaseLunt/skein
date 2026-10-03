import { describe, expect, test } from 'vitest';
import type { OperatorInput, SimEvent } from '../transport/types';
import { clampTick } from '../transport/ticks';
import { DEFAULT_SNAPSHOT_BUDGET, MIN_SNAPSHOT_BUDGET } from '../transport/workerOptions';
import { EventLog, InputLog, SNAPSHOT_INTERVAL, planSeek, snapshotBudget, thinSnapshots } from './session';

const input = (e: number): OperatorInput => ({ SetPatrolArea: { center: { e, n: 0 }, radius: 10 } });

const confirmed = (tick: number, seq: number): SimEvent => ({
  tick,
  kind: { TrackConfirmed: { track: { origin: 1, seq }, number: 1 } },
});

describe('EventLog', () => {
  test('keeps each tick once when a seek re-simulates it', () => {
    const log = new EventLog();
    log.add([confirmed(5, 0), confirmed(40, 1)], 50);
    expect(log.takeUnsent().map((e) => e.tick)).toEqual([5, 40]);
    // Seek back to 10 and play on to 60: ticks 1–50 come again; only 51–60 are new.
    log.add([confirmed(5, 0)], 10);
    log.add([confirmed(40, 1), confirmed(55, 2)], 60);
    expect(log.takeUnsent().map((e) => e.tick)).toEqual([55]);
    expect(log.takeUnsent()).toEqual([]);
  });

  test('a branch discards the events after it, and the new future is logged', () => {
    const log = new EventLog();
    log.add([confirmed(5, 0), confirmed(40, 1), confirmed(80, 2)], 100);
    log.takeUnsent();
    expect(log.branch(30).map((e) => e.tick)).toEqual([5]);
    log.add([confirmed(41, 3)], 60);
    expect(log.takeUnsent().map((e) => e.tick)).toEqual([41]);
  });

  test("keeps the look-ahead's events apart until promoted or passed, and forgets them on a branch", () => {
    const log = new EventLog();
    log.add([confirmed(5, 0)], 100);
    log.takeUnsent();
    // Only the ticks past what is known: 50 is within the horizon.
    log.addAhead([confirmed(50, 9), confirmed(150, 1), confirmed(250, 2)], 300);
    expect([log.horizon, log.reach]).toEqual([100, 300]);
    expect(log.takeUnsent()).toEqual([]);
    // A seek restores the look-ahead's snapshot at 200: its ticks join the log.
    log.promote(200);
    expect(log.takeUnsent().map((e) => e.tick)).toEqual([150]);
    expect(log.horizon).toBe(200);
    // Playback passes 250 with its own run: the look-ahead's copy is not logged twice.
    log.add([confirmed(250, 2)], 260);
    log.promote(260);
    expect(log.takeUnsent().map((e) => e.tick)).toEqual([250]);
    // The look-ahead goes on past its reach, then a branch at 270 changes that future: what it
    // simulated is forgotten, and its reach falls back to the branch.
    log.addAhead([confirmed(350, 3)], 400);
    expect(log.reach).toBe(400);
    log.branch(270);
    expect([log.horizon, log.reach]).toEqual([270, 270]);
    // A seek that restores a snapshot at 400 later (the look-ahead's, simulated again after the
    // branch) brings none of the old future's events.
    log.promote(400);
    expect(log.takeUnsent()).toEqual([]);
    expect(log.horizon).toBe(400);
  });

  test('knows its horizon: the latest tick simulated, kept by a seek back, moved back by a branch', () => {
    const log = new EventLog();
    log.add([], 50);
    expect(log.horizon).toBe(50);
    log.add([], 10);
    expect(log.horizon).toBe(50);
    log.branch(30);
    expect(log.horizon).toBe(30);
  });
});

describe('InputLog', () => {
  test('keeps live inputs, including two in the same tick', () => {
    const log = new InputLog();
    expect(log.beginLiveInput(10, 10)).toBe(false);
    log.push({ tick: 11, input: input(1) });
    expect(log.beginLiveInput(10, 10)).toBe(false);
    log.push({ tick: 11, input: input(2) });
    expect(log.after(10)).toHaveLength(2);
  });

  test('replays after a seek back, and branches when an input arrives behind the simulated horizon', () => {
    const log = new InputLog();
    log.push({ tick: 50, input: input(1) });
    log.push({ tick: 300, input: input(2) });
    // A seek back to 100 replays what comes after it; an input at 120, with 400 simulated, branches.
    log.seeked();
    expect(log.after(100).map((s) => s.tick)).toEqual([300]);
    expect(log.beginLiveInput(120, 400)).toBe(true);
    expect(log.after(0).map((s) => s.tick)).toEqual([50]);
    // The branch is the new horizon.
    expect(log.beginLiveInput(121, 121)).toBe(false);
  });

  test('an input at the horizon does not branch: one still pending for the next tick stays (M2)', () => {
    // Paused at 3,100, the horizon, with X sent for 3,101; a seek to 3,100 itself, then Y.
    const log = new InputLog();
    log.push({ tick: 3101, input: input(1) });
    log.seeked();
    expect(log.beginLiveInput(3100, 3100)).toBe(false);
    log.push({ tick: 3101, input: input(2) });
    expect(log.after(3100).map((s) => 'input' in s ? s.input : null)).toEqual([input(1), input(2)]);
  });
});

describe('the snapshot budget', () => {
  const every = (to: number, bytes = 1) => new Map(Array.from({ length: to / SNAPSHOT_INTERVAL + 1 }, (_, i) => [i * SNAPSHOT_INTERVAL, bytes]));

  test("a laptop's 64 MiB where the device does not say; 8 MiB a GiB, from 8 MiB up to it", () => {
    expect(DEFAULT_SNAPSHOT_BUDGET).toBe(64 * 2 ** 20);
    expect(MIN_SNAPSHOT_BUDGET).toBe(8 * 2 ** 20);
    expect(snapshotBudget(undefined)).toBe(DEFAULT_SNAPSHOT_BUDGET);
    expect(snapshotBudget(8)).toBe(64 * 2 ** 20);
    expect(snapshotBudget(4)).toBe(32 * 2 ** 20);
    expect(snapshotBudget(0.5)).toBe(8 * 2 ** 20);
    expect(snapshotBudget(Number.NaN)).toBe(DEFAULT_SNAPSHOT_BUDGET);
  });

  test('drops nothing within the budget', () => {
    expect(thinSnapshots(every(12_000), 6000, 121)).toEqual([]);
  });

  test('keeps every snapshot within a window of the playhead, every second out to twice it, and so on', () => {
    const sizes = every(12_000);
    const drop = new Set(thinSnapshots(sizes, 6000, 60));
    const kept = [...sizes.keys()].filter((t) => !drop.has(t));
    // Worked by hand: a 1,600-tick window keeps 59 of the 121 (tick 0, all 31 within 1,500, and
    // 16, 8 and 3 in the three bands beyond); a 1,700-tick window would keep 61, over the 60.
    expect(kept).toHaveLength(59);
    expect(kept).toContain(0);
    for (let t = 4500; t <= 7500; t += 100) expect(kept).toContain(t);
    expect(kept).toEqual(expect.arrayContaining([4400, 4200, 3000, 7600, 7800, 9000, 2800, 9200, 800, 11_200, 12_000]));
    for (const t of [4300, 7700, 2900, 9100, 2600, 9400, 400, 11_600]) expect(kept).not.toContain(t);
  });

  test('weighs each snapshot by its size', () => {
    const sizes = every(1000);
    sizes.set(900, 50);
    const drop = thinSnapshots(sizes, 0, 20);
    expect(drop).toContain(900);
  });
});

describe('seek planning', () => {
  test('uses the latest snapshot at or before the target', () => {
    expect(planSeek([0, 100, 200, 300], 250)).toBe(200);
    expect(planSeek([0, 100], 100)).toBe(100);
    expect(planSeek([], 40)).toBe(0);
  });

  test('clamps targets into the scenario', () => {
    expect(clampTick(-5, 6000)).toBe(0);
    expect(clampTick(9999, 6000)).toBe(6000);
    expect(clampTick(12.6, 6000)).toBe(13);
    expect(clampTick(Number.NaN, 6000)).toBe(0);
  });
});
