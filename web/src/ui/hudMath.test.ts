import { describe, expect, test } from 'vitest';
import { ACTIVITY_CODE, CONTACT_STRIDE, droneState } from '../transport/frame';
import type { CustodyView } from '../transport/types';
import {
  MAX_MESSAGE_SAMPLES,
  type MessageHistory,
  custodyBreakdown,
  custodyFigure,
  custodyRuleText,
  evaluatorHeld,
  exerciseName,
  fell,
  fleetCounts,
  fleetSummary,
  heldTracks,
  messageRate,
  messageRateText,
  messageRateTitle,
  newMessageHistory,
  nextUnheld,
  recordMessages,
  sameTimeState,
  timeState,
  timeStateText,
  timeStateWords,
  unheldTracks,
} from './hudMath';

/** An operator track with identity (origin, seq); other fields fixed (TRACK_STRIDE 14, one slot, no number). */
const track = (origin: number, seq: number) => [origin, seq, 0, 0, 0, 0, 0, 25, 0, 25, 0, 0, 1, 0];

/** The evaluator's custody rule as the engine reports it (`viewConfig`): `CUSTODY_RULE` and the 3σ gate. */
const RULE: CustodyView = { rule: { MaxAge: { max_age_s: 5 } }, gate_sigma: 3 };

describe('the custody figure', () => {
  const tracks = new Float32Array([...track(1, 0), ...track(2, 7), ...track(4, 1)]);

  test('counts distinct operator tracks a custody or handover link reaches', () => {
    // Drone 3 holds (1, 0) and drone 6 hands it over: one track. Drone 5 holds (2, 7). A link to a
    // track not in the picture counts for nothing.
    const links = new Float32Array([3, 1, 0, 0, 5, 2, 7, 0, 6, 1, 0, 1, 8, 9, 9, 0]);
    expect(heldTracks(tracks, links)).toBe(2);
    expect(unheldTracks(tracks, links)).toEqual([{ origin: 4, seq: 1 }]);
  });

  test('the evaluator counts vehicles its custody rule pairs with a track', () => {
    // VEHICLE_STRIDE 6: e, n, u, heading, holder origin, holder seq (−1 when none).
    const vehicles = new Float32Array([0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, -1, 0, 0, 0, 0, 2, 7]);
    expect(evaluatorHeld(vehicles)).toBe(2);
  });

  test('reads N of the vehicles the exercise declares: amber when short, duplicates never clamped, the evaluator named in Truth', () => {
    const base = { held: 11, evaluator: 10, unheld: 1, declared: 12, custody: RULE };
    const short = custodyFigure({ ...base, lens: 'picture' });
    expect(short.text).toBe('11/12 held');
    expect(short.tone).toBe('short');
    // The count of vehicles is exercise metadata, not something the station senses.
    expect(short.title).toContain('12 declared in the exercise');
    expect(short.title).toContain('1 unheld');
    expect(custodyFigure({ ...base, held: 12, unheld: 0, lens: 'picture' })).toMatchObject({ text: '12/12 held', tone: 'held' });
    // More tracks than vehicles: duplicate tracks, shown as such rather than clamped to 12/12.
    expect(custodyFigure({ ...base, held: 13, lens: 'picture' })).toMatchObject({ text: '13/12 · duplicates', tone: 'held' });
    // Under View as the HUD stays the operator's instrument; a click shows the operator picture,
    // where the unheld track it selects is drawn (M5).
    const viewed = custodyFigure({ ...base, lens: 'view' });
    expect(viewed.text).toBe('11/12 held');
    expect(viewed.title).toContain('click to show the operator picture and select the next unheld track');
    expect(short.title).toContain('click to select the next unheld track');
    const truth = custodyFigure({ ...base, lens: 'truth' });
    expect(truth.title).not.toContain('click');
    expect(truth).toMatchObject({ text: '10/12 in custody · evaluator', tone: 'truth' });
    // The whole custody rule (spec §6.8, CUSTODY_RULE), not the age alone.
    expect(truth.title).toContain('3σ gate');
    expect(truth.title).toContain('at most 5 s old');
    expect(truth.title).toContain('associated with that vehicle');
    expect(truth.title).toContain('12 declared in the exercise');
    // The rule's words come from what the engine reports, not from a copy of it.
    const tenSeconds = custodyFigure({ ...base, lens: 'truth', custody: { rule: { MaxAge: { max_age_s: 10 } }, gate_sigma: 3 } });
    expect(tenSeconds.title).toContain('at most 10 s old');
    // During launch spin-up with no tracks yet, 0/12 stays neutral rather than warning amber.
    const launch = custodyFigure({ lens: 'picture', held: 0, evaluator: 0, unheld: 0, declared: 12, custody: RULE, launching: true });
    expect(launch).toMatchObject({ text: '0/12 held', tone: 'held' });
    expect(launch.title).toContain('fleet launching, no tracks confirmed yet');
    // Once launch grace ends or an unheld track exists, 0/12 returns to attention amber.
    expect(custodyFigure({ lens: 'picture', held: 0, evaluator: 0, unheld: 0, declared: 12, custody: RULE, launching: false }).tone).toBe('short');
    expect(custodyFigure({ lens: 'picture', held: 0, evaluator: 0, unheld: 1, declared: 12, custody: RULE, launching: true }).tone).toBe('short');
  });

  test('words the custody rule the engine reports (M10): the gate, the rule and the assignment', () => {
    expect(custodyRuleText(RULE)).toBe(
      "an operator track has the vehicle's true position inside its 3σ gate, a contributing measurement at most 5 s old, and is associated with that vehicle",
    );
    expect(custodyRuleText({ rule: { MaxSigma: { max_sigma_m: 25 } }, gate_sigma: 3 })).toBe(
      "an operator track has the vehicle's true position inside its 3σ gate, a position standard deviation of at most 25 m, and is associated with that vehicle",
    );
    expect(custodyRuleText({ rule: 'ThreeSigma', gate_sigma: 3 })).toBe(
      "an operator track has the vehicle's true position inside its 3σ gate and is associated with that vehicle",
    );
  });

  test('when short in the Picture lens, says why: the tracks no drone holds, and at least how many vehicles have no track', () => {
    // 10 held and 1 unheld: 11 tracks for 12 declared vehicles.
    const both = custodyBreakdown({ lens: 'picture', held: 10, unheld: 1, declared: 12 })!;
    expect(both.text).toBe('1 unheld · 1 untracked');
    expect(both.title).toContain('1 operator track no drone holds');
    // A duplicate track would stand in for a vehicle with none: declared minus tracks is a floor.
    expect(both.title).toContain('at least 1 of the 12 declared vehicles has no operator track');
    // Every track held: the shortfall is vehicles without one.
    expect(custodyBreakdown({ lens: 'picture', held: 10, unheld: 0, declared: 12 })!.text).toBe('2 untracked');
    const three = custodyBreakdown({ lens: 'picture', held: 9, unheld: 0, declared: 12 })!;
    expect(three.title).toContain('at least 3 of the 12 declared vehicles have no operator track');
    // As many tracks as vehicles: no count of untracked vehicles is claimed.
    const even = custodyBreakdown({ lens: 'picture', held: 10, unheld: 2, declared: 12 })!;
    expect(even.text).toBe('2 unheld');
    expect(even.title).toContain('not known');
    // More tracks than vehicles: some are duplicates; still no count of untracked vehicles.
    const dup = custodyBreakdown({ lens: 'picture', held: 10, unheld: 3, declared: 12 })!;
    expect(dup.text).toBe('3 unheld');
    expect(dup.text).not.toContain('untracked');
    expect(dup.title).toContain('13 operator tracks for 12 declared vehicles');
    expect(dup.title).toContain('not known');
    // Only when short, and wherever the figure is the operator's: Picture and View as (M5). Truth
    // shows the evaluator's count.
    expect(custodyBreakdown({ lens: 'picture', held: 12, unheld: 0, declared: 12 })).toBeNull();
    expect(custodyBreakdown({ lens: 'picture', held: 13, unheld: 0, declared: 12 })).toBeNull();
    expect(custodyBreakdown({ lens: 'truth', held: 10, unheld: 1, declared: 12 })).toBeNull();
    expect(custodyBreakdown({ lens: 'view', held: 10, unheld: 1, declared: 12 })).toEqual(both);
  });

  test('flashes only when it falls short on one timeline in one lens, not when a seek or a lens switch changes it', () => {
    const at = (n: number, lens: 'picture' | 'truth' = 'picture', jumps = 0) => ({ n, lens, jumps });
    expect(fell(null, at(11), 12)).toBe(false);
    expect(fell(at(12), at(11), 12)).toBe(true);
    expect(fell(at(11), at(10), 12)).toBe(true);
    expect(fell(at(11), at(11), 12)).toBe(false);
    expect(fell(at(11), at(12), 12)).toBe(false);
    // A duplicate track merged: fewer tracks held, the count still at or above the declared vehicles.
    expect(fell(at(13), at(12), 12)).toBe(false);
    expect(fell(at(12), at(10, 'truth'), 12)).toBe(false);
    expect(fell(at(12, 'truth'), at(11, 'truth'), 12)).toBe(true);
    expect(fell(at(12, 'picture', 3), at(11, 'picture', 4), 12)).toBe(false);
  });

  test('a click selects the next unheld track in identity order, cycling', () => {
    const unheld = [
      { origin: 2, seq: 1 },
      { origin: 4, seq: 0 },
      { origin: 4, seq: 3 },
    ];
    expect(nextUnheld(unheld, null)).toEqual({ origin: 2, seq: 1 });
    expect(nextUnheld(unheld, { kind: 'drone', id: 7 })).toEqual({ origin: 2, seq: 1 });
    expect(nextUnheld(unheld, { kind: 'track', origin: 2, seq: 1 })).toEqual({ origin: 4, seq: 0 });
    // A selected track that is held (or gone) still orders the cycle.
    expect(nextUnheld(unheld, { kind: 'track', origin: 4, seq: 1 })).toEqual({ origin: 4, seq: 3 });
    expect(nextUnheld(unheld, { kind: 'track', origin: 4, seq: 3 })).toEqual({ origin: 2, seq: 1 });
    expect(nextUnheld([], null)).toBeNull();
  });
});

/** A drone layer holding one drone per activity code in `codes`. */
/** CONTACT rows of heard drones 1, 2, … last heard doing `codes`, in order. */
const heardDoing = (...codes: number[]) => {
  const contact = new Float32Array(codes.length * CONTACT_STRIDE);
  codes.forEach((c, i) => contact.set([i + 1, 0, c, -1, -1, 0, 0, 0], i * CONTACT_STRIDE));
  return contact;
};

describe('the fleet bar', () => {
  test('counts drones by activity', () => {
    const { Custody, Handover, Search, Idle } = ACTIVITY_CODE;
    expect(fleetCounts(heardDoing(Custody, Custody, Handover, Search, Idle))).toEqual({ custody: 2, handover: 1, search: 1, idle: 1 });
  });

  test("counts a patrolling drone as searching, as the map's symbols and badges do: one rule (droneState)", () => {
    expect(fleetCounts(heardDoing(ACTIVITY_CODE.Patrol, ACTIVITY_CODE.Patrol))).toEqual({ custody: 0, handover: 0, search: 2, idle: 0 });
    for (const code of Object.values(ACTIVITY_CODE)) {
      const counts = fleetCounts(heardDoing(code));
      expect(counts[droneState(code)], `code ${code}`).toBe(1);
    }
  });

  test('reads custody (handing over included) and search', () => {
    const s = fleetSummary({ custody: 22, handover: 2, search: 25, idle: 1 });
    expect(s.text).toBe('24 custody · 25 search');
    expect(s.title).toBe('22 holding · 2 handing over · 25 searching or on patrol · 1 idle');
  });
});

test("the fleet bar counts each drone the station has heard by its last-heard activity; a never-heard drone is in no segment (U11)", () => {
  const contact = new Float32Array([1, 0, 3, 7, 1, 1, 0, 0, 2, 1, 4, -1, -1, 2, 2, 0, 3, 0, 2, -1, -1, 0, 0, 0]);
  expect(fleetCounts(contact)).toEqual({ custody: 1, handover: 1, search: 1, idle: 0 });
});

describe('the message rate', () => {
  test('is messages per drone-second over the last ten simulated seconds', () => {
    const history = [
      { tick: 0, messages: 0 },
      { tick: 100, messages: 500 },
      { tick: 200, messages: 1500 },
      { tick: 250, messages: 2000 },
    ];
    // The window starts at 150, 100 ticks before 250; its baseline is the latest sample at or before
    // it, tick 100. (2,000 − 500) messages in 15 s from 50 drones: 2 per drone-second.
    expect(messageRate(history, 50, 10)).toBe(2);
    expect(messageRate(history.slice(0, 1), 50, 10)).toBeNull();
    // Before a simulated second has played (after a seek), a dash where the figure goes, as a
    // readout with no value yet, and the tooltip says when it is measured (C7, cold visitor #8).
    expect(messageRateText(null)).toBe('— msg/s·drone');
    expect(messageRateText(2)).toBe('2.0 msg/s·drone');
    expect(messageRateTitle(null)).toBe(
      'Measured once 1 s has played since the start or the latest seek: messages each drone sends per second, over the last 10 simulated seconds played',
    );
    expect(messageRateTitle(2)).toBe('Messages each drone sends per second, over the last 10 simulated seconds played since the start or the latest seek');
    expect(messageRate([{ tick: 0, messages: 0 }, { tick: 5, messages: 9 }], 50, 10)).toBeNull();
  });

  test('keeps a baseline when samples are sparse (16×): the latest sample at or before the window start', () => {
    // Samples at the figures' 1 Hz land about 160 ticks apart at 16×, more than the 100-tick window, so no other sample
    // lies within it of the newest (here 80 and 185). The baseline is then the sample before the window: 105 ticks back.
    const sparse = [
      { tick: 0, messages: 0 },
      { tick: 80, messages: 400 },
      { tick: 185, messages: 925 },
    ];
    // (925 − 400) messages in 10.5 s from 50 drones: 1 per drone-second.
    expect(messageRate(sparse, 50, 10)).toBe(1);
  });
});

describe('the message rate across seeks (C7: it invents no number)', () => {
  /** A frame's tick and cumulative message count; a preview is a seek's frame on its way. */
  const frame = (tick: number, messages: number, preview = false) => ({ tick, stats: { droneMessages: messages, preview } });
  /** 50 drones at 10 Hz: the rate the HUD prints from the samples. */
  const rate = (h: MessageHistory) => messageRate(h.samples, 50, 10);
  /** Play from `from` to `to`, sampled every 5 ticks, 10 messages a tick (2 per drone-second), after `jumps` starts and seeks. */
  const play = (h: MessageHistory, from: number, to: number, jumps: number) => {
    for (let t = from; t <= to; t += 5) recordMessages(h, frame(t, 10 * t), jumps);
  };

  test('a forward seek starts it afresh: it waits for a played second, then shows the number again', () => {
    const h = newMessageHistory();
    // The start frame is the first jump.
    play(h, 0, 300, 1);
    expect(rate(h)).toBe(2);
    // A seek from 00:30 to 15:00: its preview (the snapshot at 8,900), then its landing, each a jump.
    recordMessages(h, frame(8900, 89_000, true), 2);
    recordMessages(h, frame(9000, 90_000), 3);
    expect(rate(h)).toBeNull();
    expect(messageRateText(rate(h))).toBe('— msg/s·drone');
    // Half a second played: still waiting. A whole second: the number, over what was played since.
    play(h, 9005, 9005, 3);
    expect(rate(h)).toBeNull();
    play(h, 9010, 9010, 3);
    expect(rate(h)).toBe(2);
    expect(h.samples.map((x) => x.tick)).toEqual([9000, 9005, 9010]);
  });

  test('a seek back starts it afresh, whether or not the sampler saw the preview', () => {
    const h = newMessageHistory();
    play(h, 0, 600, 1);
    // Seen: the preview at the snapshot 5,500 ticks back, then the landing.
    recordMessages(h, frame(0, 0, true), 2);
    recordMessages(h, frame(56, 560), 3);
    expect(rate(h)).toBeNull();
    // Missed: only the landing of the next seek back is sampled, two jumps on.
    play(h, 60, 200, 3);
    expect(rate(h)).toBe(2);
    recordMessages(h, frame(20, 200), 5);
    expect(rate(h)).toBeNull();
    expect(h.samples).toEqual([{ tick: 20, messages: 200 }]);
  });

  test('a preview is never recorded: nothing was played to reach it', () => {
    const h = newMessageHistory();
    play(h, 0, 100, 1);
    // The snapshot the seek starts from, and its progress as it settles: previews, each a jump.
    recordMessages(h, frame(4000, 40_000, true), 2);
    recordMessages(h, frame(4200, 42_000, true), 3);
    recordMessages(h, frame(4400, 44_000, true), 4);
    expect(h.samples).toEqual([]);
    expect(rate(h)).toBeNull();
    recordMessages(h, frame(4500, 45_000), 5);
    expect(h.samples).toEqual([{ tick: 4500, messages: 45_000 }]);
  });

  test('keeps one sample per new tick, at most MAX_MESSAGE_SAMPLES', () => {
    const h = newMessageHistory();
    // A paused session sampled again and again adds nothing.
    for (let k = 0; k < 3; k++) recordMessages(h, frame(50, 500), 1);
    expect(h.samples).toHaveLength(1);
    play(h, 55, 55 + 5 * MAX_MESSAGE_SAMPLES, 1);
    expect(h.samples).toHaveLength(MAX_MESSAGE_SAMPLES);
    expect(h.samples[h.samples.length - 1].tick).toBe(55 + 5 * MAX_MESSAGE_SAMPLES);
  });
});

test('the time chip: at the head, behind it, at the end of the run (design §4.3, F9)', () => {
  // A seek ahead of the head, while it settles: the head moves with it.
  expect([timeState(3000, 3000, 12000), timeState(3200, 3000, 12000)]).toEqual([{ kind: 'head' }, { kind: 'head' }]);
  expect(timeState(1800, 3100, 12000)).toEqual({ kind: 'replay', head: 3100 });
  expect(timeState(12000, 12000, 12000)).toEqual({ kind: 'complete' });
  // A seek to the end still simulating: the run is not complete until the head is there too (Draw is still on).
  expect(timeState(12000, 8000, 12000)).toEqual({ kind: 'head' });
  expect([{ kind: 'head' } as const, { kind: 'replay', head: 4600 } as const, { kind: 'complete' } as const].map((s) => timeStateText(s, 10))).toEqual([
    'AT HEAD',
    'REPLAY · head T+07:40',
    'RUN COMPLETE',
  ]);
  // In its parts: the state in capitals, tracked; in replay the head's time, a clock, set in Mono as the clock beside it.
  expect([{ kind: 'head' } as const, { kind: 'replay', head: 4600 } as const].map((s) => timeStateWords(s, 10))).toEqual([
    { state: 'AT HEAD', head: null },
    { state: 'REPLAY', head: 'T+07:40' },
  ]);
  // The chip re-renders only when what it shows changes: another head behind is another chip.
  expect([
    sameTimeState({ kind: 'head' }, { kind: 'head' }),
    sameTimeState({ kind: 'replay', head: 3100 }, { kind: 'replay', head: 3100 }),
    sameTimeState({ kind: 'replay', head: 3100 }, { kind: 'replay', head: 3200 }),
    sameTimeState({ kind: 'head' }, { kind: 'complete' }),
  ]).toEqual([true, true, false, false]);
});

test('the exercise in the strip: scenario and place; below 1500 px the scenario alone, the whole in its tooltip (design §4.3, §3.2)', () => {
  const full = 'Valley Watch · Valley of Fire, NV';
  expect(exerciseName('Valley Watch — Valley of Fire, NV', false)).toEqual({ text: full, title: full });
  expect(exerciseName('Valley Watch — Valley of Fire, NV', true)).toEqual({ text: 'Valley Watch', title: full });
  // A synthetic world names no place: its tile's `name` is a file slug (`test-ridges`), never shown.
  expect(exerciseName('Test Ridges', false)).toEqual({ text: 'Test Ridges', title: 'Test Ridges' });
});
