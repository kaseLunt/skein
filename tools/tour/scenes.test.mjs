// What the tour's scene search computes with no run (tools/tour/scenes-lib.mjs), and the committed record held to the
// premises it was found by (docs/perf/tour/scenes.json): every stretch the search's rule asks for is in the ticks it
// wrote. No run is made here; `node tools/tour/scenes.mjs --check` makes the search again.
//   node --test tools/tour/scenes.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { identitySpans, identityTakes, lostIdentitiesTaken } from './identity-takes-lib.mjs';
import { POINTS, compass, firstStretch, stretchAround } from './scenes-lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const record = JSON.parse(readFileSync(join(ROOT, 'docs/perf/tour/scenes.json'), 'utf8'));

test('the unbroken stretch round an index: its first and last index, to the ends of what was read, and null where the value is another', () => {
  // Indexed by tick: no entry before tick 3.
  const v = [];
  for (const [i, x] of [[3, 'a'], [4, 'a'], [5, 'b'], [6, 'a'], [7, 'a'], [8, 'a']]) v[i] = x;
  assert.deepEqual(stretchAround(v, 3, 'a'), { from: 3, until: 4 });
  assert.deepEqual(stretchAround(v, 4, 'a'), { from: 3, until: 4 });
  assert.deepEqual(stretchAround(v, 5, 'b'), { from: 5, until: 5 });
  assert.deepEqual(stretchAround(v, 7, 'a'), { from: 6, until: 8 });
  assert.equal(stretchAround(v, 5, 'a'), null);
  assert.equal(stretchAround(v, 2, 'a'), null);
  assert.equal(stretchAround(v, 9, 'a'), null);
});

test('the first stretch at or after an index: one already standing there is taken from that index, not from where it began', () => {
  const v = ['a', 'a', 'b', 'b', 'a', 'b', 'b', 'b'];
  assert.deepEqual(firstStretch(v, 0, 'b'), { from: 2, until: 3 });
  assert.deepEqual(firstStretch(v, 3, 'b'), { from: 3, until: 3 });
  assert.deepEqual(firstStretch(v, 4, 'b'), { from: 5, until: 7 });
  assert.deepEqual(firstStretch(v, 0, 'a'), { from: 0, until: 1 });
  assert.equal(firstStretch(v, 5, 'a'), null);
  assert.equal(firstStretch(v, 0, 'c'), null);
});

test('a compass point in words: the nearest of eight, clockwise from north, each 45 degrees wide', () => {
  assert.deepEqual(POINTS, ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']);
  // The eight points themselves, and an offset 20 degrees to either side of each, which is still that point.
  POINTS.forEach((point, i) => {
    for (const off of [-20, 0, 20]) {
      const a = ((i * 45 + off) * Math.PI) / 180;
      assert.equal(compass(Math.sin(a), Math.cos(a)), point, `${i * 45 + off} degrees`);
    }
  });
  // 25 degrees off is the next point.
  assert.equal(compass(Math.sin((25 * Math.PI) / 180), Math.cos((25 * Math.PI) / 180)), 'north-east');
  assert.equal(compass(-278, 418), 'north-west');
});

test('the committed record is the search’s own: its rule, five steps in the tour’s order, each on a seed of 1 to 20', () => {
  assert.equal(record.generator, 'node tools/tour/scenes.mjs');
  assert.deepEqual([record.tick_hz, record.seeds, record.search_ticks], [10, 20, 4800]);
  assert.deepEqual(record.steps.map((s) => s.step), [1, 2, 3, 4, 5]);
  assert.deepEqual(record.steps.map((s) => s.scenario), ['scenarios/valley-watch.json', 'scenarios/valley-watch.json', 'scenarios/valley-watch-contested.json', 'scenarios/cut-off.json', 'scenarios/stranded.json']);
  for (const s of record.steps) {
    assert.ok(Number.isInteger(s.seed) && s.seed >= 1 && s.seed <= record.seeds, `step ${s.step}: seed ${s.seed}`);
    // The first seed that meets the premise: every seed before it was searched and has none.
    assert.equal(s.seeds_searched, s.seed, `step ${s.step}`);
    assert.equal(JSON.parse(readFileSync(join(ROOT, s.scenario), 'utf8')).format, 'skein-scenario-v1');
  }
});

test('each scene’s ticks meet the premise it was found by, for as long as the premise asks', () => {
  const p = record.premise;
  const hz = record.tick_hz;
  const [s1, s2, s3, s4, s5] = record.steps;
  // Step 1: one short for `short_s` before the last vehicle is found, whole for `whole_s` from there, inside what was searched.
  assert.ok(s1.found_tick - s1.short_from_tick >= p.short_s * hz);
  assert.ok(s1.whole_through_tick - s1.found_tick + 1 >= p.whole_s * hz);
  assert.ok(s1.found_tick <= record.search_ticks);
  // Step 2: held for `held_s`; won within `won_within_s` before the outbid tick; handed over within `handover_within_s`;
  // the row names both from the tick after the win at the earliest; the count unchanged round it; both records still
  // saying so for as long as asked.
  assert.ok(s2.outbid_tick - s2.held_since_tick >= p.held_s * hz);
  assert.ok(s2.won_tick < s2.outbid_tick && s2.outbid_tick - s2.won_tick <= p.won_within_s * hz);
  assert.ok(s2.row_both_from_tick > s2.won_tick && s2.row_both_from_tick <= s2.outbid_tick);
  assert.ok(s2.handed_over_tick > s2.outbid_tick && s2.handed_over_tick - s2.outbid_tick <= p.handover_within_s * hz);
  assert.ok(s2.count.from_tick <= s2.outbid_tick - p.count_before_s * hz && s2.count.through_tick >= s2.handed_over_tick + p.count_after_s * hz);
  assert.ok(s2.says_handed_over_through_tick + 1 - s2.handed_over_tick >= p.handed_over_said_s * hz);
  assert.ok(s2.says_won_through_tick + 1 - s2.handed_over_tick >= p.won_said_s * hz);
  assert.ok(s2.count.held === s2.count.tracks && s2.from_drone !== s2.to_drone && s2.los_loss_s > 0 && s2.outbid_tick <= record.search_ticks);
  // Where the newcomer lay is the compass point of the two positions written beside it.
  const o = s2.at_outbid;
  assert.equal(o.to_drone_lies, compass(o.to_drone.e - o.from_drone.e, o.to_drone.n - o.from_drone.n));
  // Step 3: the first measured cell at or after the switch-on, within the gate's bound.
  assert.ok(s3.first_measured_tick >= s3.on_tick && s3.first_measured_tick - s3.on_tick <= s3.gate_bound_ticks);
  // Step 4: all silent after the cut begins, all heard within `heard_within_s` of the heal, and the returning drone's hold
  // older than the cut.
  assert.ok(s4.all_silent_tick > s4.cut_from_tick && s4.all_silent_tick < s4.cut_to_tick);
  assert.ok(s4.all_heard_tick >= s4.cut_to_tick && s4.all_heard_tick - s4.cut_to_tick <= p.heard_within_s * hz);
  assert.ok(s4.returning.held_since_tick < s4.cut_from_tick && s4.cut_drones < s4.fleet);
  // Step 5: out, the order, the climb, heard, all heard, the order whole, then every vehicle held, in that order.
  const order = [s5.out_tick, s5.order_tick, s5.climb_tick, s5.heard_tick, s5.all_heard_tick, s5.order_whole_tick, s5.held_all_tick];
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(s5.out_tick < s5.order_tick && s5.order_tick < s5.climb_tick && s5.climb_tick < s5.heard_tick && s5.order_whole_tick < s5.held_all_tick);
  assert.equal(s5.heard_drone, s5.climb_drone);
});

// The identity-take scan (tools/tour/identity-takes.mjs): the smoke suite's selected-track scene, by its premise.
const id = (origin, seq) => ({ origin, seq });
const confirmed = (tick, track, number) => ({ tick, kind: { TrackConfirmed: { track, number } } });
const renamed = (tick, old, to, number, retired = null) => ({ tick, kind: { TrackRenamed: { old, new: to, number, retired } } });
const dropped = (tick, track, number, neighbor = null) => ({ tick, kind: { TrackDropped: { track, number, last_measured: { e: 0, n: 0, tick }, neighbor } } });
const PREMISE = { heldTicks: 300, keepsTicks: 600 };

test('the picture’s spans: who held which identity when, and how each left it: dropped, renamed away, merged over, or held at the end', () => {
  const { spans, confirmed: born } = identitySpans(
    [
      confirmed(100, id(8, 1), 6),
      confirmed(200, id(8, 2), 7),
      confirmed(300, id(3, 0), 9),
      // T007's track takes D8·#1, which T006 holds: the two merge, T006 survives.
      renamed(900, id(8, 2), id(8, 1), 6, 7),
      // T009's track takes D2·#5, which nobody holds, and keeps its number.
      renamed(1000, id(3, 0), id(2, 5), 9),
      // T012 is confirmed and merged into T009's identity: the lower number, 9, survives on D2·#5, so nothing passes.
      confirmed(1100, id(4, 4), 12),
      renamed(1200, id(4, 4), id(2, 5), 9, 12),
      // T005 is confirmed and T009 merges into its identity under T005's number: D5·#0 stays T005's.
      confirmed(1300, id(5, 0), 5),
      renamed(1400, id(2, 5), id(5, 0), 5, 9),
      dropped(1500, id(8, 1), 6),
    ],
    2000,
  );
  assert.deepEqual(spans.get('8.2'), [{ number: 7, from: 200, until: 900, how: 'renamed' }]);
  assert.deepEqual(spans.get('8.1'), [{ number: 6, from: 100, until: 1500, how: 'dropped' }]);
  assert.deepEqual(spans.get('3.0'), [{ number: 9, from: 300, until: 1000, how: 'renamed' }]);
  assert.deepEqual(spans.get('2.5'), [{ number: 9, from: 1000, until: 1400, how: 'renamed' }]);
  assert.deepEqual(spans.get('5.0'), [{ number: 5, from: 1300, until: 2000, how: 'held' }]);
  assert.deepEqual([born.get(7), born.get(12)], [{ tick: 200, as: '8.2' }, { tick: 1100, as: '4.4' }]);
});

test('a take that meets the premise: a number confirmed after another left an identity, under another, renamed onto it while nobody holds it, and keeping it', () => {
  // Cut Off seed 4, as the scan reads it: T007 is D8·#2 until it merges into T006 in the cut; T008 is confirmed as D10·#2
  // and takes D8·#2 at the heal.
  const seed4 = [confirmed(100, id(8, 1), 6), confirmed(1683, id(8, 2), 7), renamed(3349, id(8, 2), id(8, 1), 6, 7), confirmed(3361, id(10, 2), 8), renamed(4200, id(10, 2), id(8, 2), 8), renamed(5443, id(8, 2), id(8, 1), 6, 8)];
  assert.deepEqual(identityTakes(seed4, 7200, PREMISE), [
    { number: 8, identity: '8.2', takes_tick: 4200, leaves_tick: 5443, leaves: 'renamed', confirmed_tick: 3361, confirmed_as: '10.2', before: { number: 7, from: 1683, until: 3349, how: 'renamed' } },
  ]);
  // Each part of the premise, left out in turn, leaves no take.
  const without = (change) => identityTakes(change(seed4.map((e) => structuredClone(e))), 7200, PREMISE).length;
  // Confirmed before the other number left the identity: no tick with neither in the picture.
  assert.equal(without((e) => (e[3].tick = 3000, e.sort((a, b) => a.tick - b.tick))), 0);
  // The other number held it for less than the premise asks.
  assert.equal(without((e) => (e[1].tick = 3200, e)), 0);
  // It keeps it for less than a minute.
  assert.equal(without((e) => (e[5].tick = 4500, e)), 0);
  // Confirmed under that identity, not renamed onto it: the identity is reused, and no reader can part number from identity.
  assert.equal(identityTakes([confirmed(100, id(8, 2), 7), dropped(900, id(8, 2), 7), confirmed(1000, id(8, 2), 8)], 7200, PREMISE).length, 0);
  // Taken over a number that still held it, by a merge: nobody was without it.
  assert.equal(identityTakes([confirmed(100, id(8, 2), 7), confirmed(1000, id(10, 2), 3), renamed(2000, id(10, 2), id(8, 2), 3, 7)], 7200, PREMISE).length, 0);
});

test('an identity lost outright and held again later is named with the numbers that held it after: the scene the test first stood on', () => {
  // Cut Off seed 1 before v0.3.2: T006 lost at the cut as D1·#13, T014 confirmed as D25·#1 and renamed onto D1·#13 at the heal.
  const first = [confirmed(1500, id(1, 13), 6), dropped(3299, id(1, 13), 6), confirmed(3916, id(25, 1), 14), renamed(4204, id(25, 1), id(1, 13), 14)];
  assert.deepEqual(lostIdentitiesTaken(first, 7200), { '1.13': [14] });
  assert.equal(identityTakes(first, 7200, PREMISE).length, 1);
  // A likely duplicate dropped beside a neighbour is no loss, and a loss nobody takes again names nothing.
  assert.deepEqual(lostIdentitiesTaken([confirmed(100, id(2, 2), 3), dropped(500, id(2, 2), 3, { number: 4, distance_m: 30 }), confirmed(600, id(2, 2), 5), confirmed(700, id(0, 0), 13), dropped(3297, id(0, 0), 13)], 7200), {});
});
