import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { LINK_STYLES } from '../scene/radioLinks';
import { RATES } from '../state/store';
import { outsideFace } from '../ui/glyphs';
import { RUN_FIGURES, figureTicks } from './figures';
import { LOAD_SECONDS, STEPS, type Step, TOUR_MINUTES, captionIndex, frameAt, holdTick, rateOf, readingSeconds, scriptedSeconds, speedAt, tourSeconds, viewAt, viewChanges } from './steps';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '../../..');
const SCENARIOS = join(ROOT, 'scenarios');

/** What a step's checks read of its committed scenario file. */
interface ScenarioFile {
  duration_s: number;
  ground_station: { e: number; n: number };
  fleet: { count: number; launch_center: { e: number; n: number } };
  vehicles: { count: number };
  areas: unknown[];
  channel?: string;
  link_cuts?: { nodes: number[]; from_s: number; to_s: number }[];
  custody?: { helpers?: string };
  jammers?: { site: { e: number; n: number }; on: [number, number][] }[];
}

const scenarioOf = (step: Step): ScenarioFile => JSON.parse(readFileSync(join(SCENARIOS, step.scenario), 'utf8')) as ScenarioFile;
const perf = (file: string) => JSON.parse(readFileSync(join(ROOT, 'docs/perf', file), 'utf8'));
/**
 * The reconnect gate's record of Stranded (docs/perf/m2c/check-reconnect.json) and its run of `seed`, with `back`, the
 * second the station hears a member again: the outage's start and the time to reconnect, to a tenth.
 */
function strandedRecord(seed: number) {
  const gate = perf('m2c/check-reconnect.json') as { scenario: string; passed: boolean; seeds: { seed: number; episode_start_s: number; reconnect_s: number; all_heard_s: number; order_s: number; climbs: { drone: number; climbed_s: number }[] }[] };
  const run = gate.seeds.find((x) => x.seed === seed)!;
  return { gate, run, back: Math.round((run.episode_start_s + run.reconnect_s) * 10) / 10 };
}
/**
 * The tour's scenes as `tools/tour/scenes.mjs` found them (docs/perf/tour/scenes.json): each step's seed and the ticks of
 * the moments its premise names, from the engine's events, its frame layers and the drones' own records. The steps are
 * held to it below, so a scene that moves is found again by that command, and a caption left on a moment that has moved
 * fails here before any browser runs.
 */
interface Scenes {
  generator: string;
  tick_hz: number;
  /** How long the search asked each premise to stand, s: here, the stretch of the row it read round step 2's handover. */
  premise: { count_before_s: number; count_after_s: number };
  steps: [
    { scenario: string; seed: number; vehicles: number; short_from_tick: number; found_tick: number; found_number: number; whole_through_tick: number },
    {
      scenario: string;
      seed: number;
      track_number: number;
      from_drone: number;
      to_drone: number;
      held_since_tick: number;
      won_tick: number;
      row_both_from_tick: number;
      outbid_tick: number;
      los_loss_s: number;
      handed_over_tick: number;
      says_handed_over_through_tick: number;
      says_won_through_tick: number;
      count: { held: number; tracks: number; from_tick: number; through_tick: number };
      at_outbid: { to_drone_lies: string };
    },
    { scenario: string; seed: number; on_tick: number; first_measured_tick: number; gate_bound_ticks: number },
    { scenario: string; seed: number; fleet: number; cut_drones: number; cut_from_tick: number; cut_to_tick: number; all_silent_tick: number; all_heard_tick: number; returning: { drone: number; track_number: number; held_since_tick: number } },
    { scenario: string; seed: number; fleet: number; vehicles: number; inputs: string; order_tick: number; out_tick: number; climb_tick: number; climb_drone: number; heard_tick: number; heard_drone: number; all_heard_tick: number; order_whole_tick: number; held_all_tick: number },
  ];
}
const scenes = () => perf('tour/scenes.json') as Scenes;
/** A caption's second as its tick, at the run's 10 Hz. */
const tickOf = (c: { at: number }) => Math.round(c.at * 10);
/** A station number as the console names the track: `T017`. */
const trackName = (n: number) => `T${String(n).padStart(3, '0')}`;
/** A simulated second as the clock writes it: `T+05:00`. */
const clock = (s: number) => `T+${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
/** A tick as the clock writes it, the second it lies in: tick 2331 is `T+03:53`. */
const clockAt = (tick: number) => clock(Math.floor(tick / 10));
/** A count as the captions write it: `3,921`. */
const count = (n: number) => n.toLocaleString('en-US');

describe('the tour’s steps against the committed scenarios (docs/specs/2026-11-20-guide-and-tour.md)', () => {
  test('five steps, one per moment, in the design’s order', () => {
    expect(STEPS.map((s) => s.title)).toEqual(['Held at a glance', 'Hand off before losing sight', 'Jammed', 'Cut off, still working', 'Cut off by terrain, back by itself']);
    expect(STEPS.map((s) => `${s.scenario} ${s.seed}`)).toEqual(['/valley-watch.json 7', '/valley-watch.json 5', '/valley-watch-contested.json 1', '/cut-off.json 1', '/stranded.json 1']);
    // Each is the scene the search found by the step's premise (`tools/tour/scenes.mjs`): its scenario and its seed.
    const found = scenes();
    expect([found.generator, found.tick_hz]).toEqual(['node tools/tour/scenes.mjs', 10]);
    expect(STEPS.map((s) => `scenarios${s.scenario} ${s.seed}`)).toEqual(found.steps.map((s) => `${s.scenario} ${s.seed}`));
  });

  test('every step’s scenario file exists, its start and every caption lie inside the run, and its captions are in order from its start', () => {
    for (const step of STEPS) {
      expect(step.scenario, step.title).toMatch(/^\/[a-z0-9-]+\.json$/);
      expect(existsSync(join(SCENARIOS, step.scenario)), step.scenario).toBe(true);
      const run = scenarioOf(step);
      expect(step.start, step.title).toBeGreaterThan(0);
      expect(step.captions.length, step.title).toBeGreaterThan(0);
      // The first caption is the scene's own, from the second it opens at; each next one comes later, inside the run.
      const at = step.captions.map((c) => c.at);
      expect(at[0], step.title).toBe(step.start);
      expect(at, step.title).toEqual([...at].sort((a, b) => a - b));
      expect(new Set(at).size, step.title).toBe(at.length);
      expect(at[at.length - 1], step.title).toBeLessThan(run.duration_s);
      // A caption's second is a whole tick of the 10 Hz run, so it starts on the tick it names.
      for (const a of at) expect(Number.isInteger(Math.round(a * 10 * 1e6) / 1e6), `${step.title} at ${a}`).toBe(true);
    }
  });

  test('every step’s speed is a rate the timeline offers, a drone it selects is one the scenario flies, and a frame is ground inside the terrain tile', () => {
    const tile = JSON.parse(readFileSync(join(SCENARIOS, 'tiles/valley-of-fire/tile.json'), 'utf8')) as { cols: number; rows: number; cell_m: number };
    for (const step of STEPS) {
      expect(RATES as readonly number[], step.title).toContain(rateOf(step.speed));
      expect(rateOf(step.speed), step.title).toBe(step.speed * 10);
      const fleet = scenarioOf(step).fleet.count;
      for (const sel of [step.select, ...step.captions.map((c) => c.select)]) {
        if (sel?.kind === 'drone') expect(sel.id >= 1 && sel.id <= fleet, `${step.title}: D${sel.id} of ${fleet}`).toBe(true);
        // A track's identity is not known before the run: the tour selects drones alone.
        expect(sel?.kind ?? 'drone', step.title).toBe('drone');
      }
      if (step.frame) {
        const f = step.frame;
        expect([f.e0 >= 0, f.n0 >= 0, f.e1 <= tile.cols * tile.cell_m, f.n1 <= tile.rows * tile.cell_m, f.e1 - f.e0 >= 1000, f.n1 - f.n0 >= 1000], step.title).toEqual([true, true, true, true, true, true]);
      }
    }
    // Step 2 is framed on its handover, step 5 on the stranded team; the others show the whole exercise area.
    expect(STEPS.map((s) => s.frame !== undefined)).toEqual([false, true, false, false, true]);
    // One caption names a ground of its own: step 5's fast one, from which the map is framed further north, where the
    // team finds its vehicles, up to the tile's edge; the order's watch area is inside it too.
    expect(STEPS.map((s) => s.captions.map((c) => c.frame !== undefined).indexOf(true))).toEqual([-1, -1, -1, -1, 4]);
    const north = STEPS[4].captions[4].frame!;
    expect([frameAt(STEPS[1], 0), frameAt(STEPS[1], 4), frameAt(STEPS[0], 0), frameAt(STEPS[4], 0), frameAt(STEPS[4], 3), frameAt(STEPS[4], 4), frameAt(STEPS[4], 5)]).toEqual([STEPS[1].frame, STEPS[1].frame, undefined, STEPS[4].frame, STEPS[4].frame, north, north]);
    expect([north.e0 >= 0, north.e1 <= tile.cols * tile.cell_m, north.n1 === tile.rows * tile.cell_m, north.n0 > STEPS[4].frame!.n0, north.e1 - north.e0 >= 1000, north.n1 - north.n0 >= 1000]).toEqual([true, true, true, true, true, true]);
    // Step 5's frame holds where the team launches and the watch area its order draws, with 300 m round each. The
    // ground station is outside it, 4 km to the south: its caption says so, and Mesh says what the station hears.
    const [team, world] = [STEPS[4].frame!, scenarioOf(STEPS[4])];
    const inside = (e: number, n: number, pad: number) => e - pad >= team.e0 && e + pad <= team.e1 && n - pad >= team.n0 && n + pad <= team.n1 + pad;
    const launch = world.fleet.launch_center;
    expect(inside(launch.e, launch.n, 200)).toBe(true);
    const order = STEPS[4].inputs![0];
    const polygon = 'input' in order && 'AddWatchArea' in order.input ? order.input.AddWatchArea.polygon : [];
    expect([polygon.length, polygon.every((v) => inside(v.e, v.n, 100)), polygon.every((v) => v.e > north.e0 && v.e < north.e1 && v.n > north.n0 && v.n < north.n1)]).toEqual([4, true, true]);
    const station = world.ground_station;
    expect([station.n < team.n0, Math.round(Math.hypot(launch.e - station.e, launch.n - station.n) / 1000)]).toEqual([true, 4]);
    // The step opens the Orders panel, where its order's line is read, and carries the scenario's own order.
    expect(STEPS.map((s) => s.panel ?? null)).toEqual([null, null, null, null, 'orders']);
    expect(STEPS.map((s) => s.inputs !== undefined)).toEqual([false, false, false, false, true]);
    expect(JSON.parse(JSON.stringify(STEPS[4].inputs))).toEqual(JSON.parse(readFileSync(join(SCENARIOS, 'inputs/stranded-order.json'), 'utf8')));
  });

  test('every caption but a step’s last is on screen long enough to read: its words at three a second and two seconds more, at the speed it plays at; a hold waits for the visitor', () => {
    expect([readingSeconds('one two three'), readingSeconds('  one two three four five six  '), readingSeconds('a · b')]).toEqual([3, 4, 3]);
    const short: string[] = [];
    let captions = 0;
    for (const step of STEPS) {
      step.captions.slice(0, -1).forEach((c, i) => {
        captions++;
        if (c.hold) return;
        const shown = (step.captions[i + 1].at - c.at) / speedAt(step, i);
        // To a hundredth of a second: the times are tenths of simulated seconds.
        if (shown + 0.005 < readingSeconds(c.text)) short.push(`${step.title}, caption ${i}: ${shown.toFixed(1)} s for ${c.text.trim().split(/\s+/).length} words, needs ${readingSeconds(c.text).toFixed(1)} s`);
      });
    }
    expect(short).toEqual([]);
    expect(captions).toBe(18);
    // One caption plays faster than its step: step 5's, over the stretch in which the picture of the team's vehicles
    // settles, with nothing to read but its six words. Every other caption plays at its step's speed, and the last one
    // at 1× again.
    expect(STEPS.map((s) => s.captions.map((c) => c.speed ?? null))).toEqual([[null, null, null, null], [null, null, null, null], [null, null, null, null], [null, null, null, null, null], [null, null, null, null, 8, 1]]);
    expect([0, 3, 4, 5].map((i) => speedAt(STEPS[4], i))).toEqual([1, 1, 8, 1]);
    const fast = STEPS[4].captions[4];
    expect([fast.text.trim().split(/\s+/).length, (STEPS[4].captions[5].at - fast.at) / 8 >= readingSeconds(fast.text), (STEPS[4].captions[5].at - fast.at) / 16 >= readingSeconds(fast.text)]).toEqual([6, true, false]);
    // The rule bites: at the speeds and times the tour first shipped with, sixteen of its seventeen were short.
    const was: Step = { ...STEPS[2], speed: 2, captions: [{ ...STEPS[2].captions[0], at: 290 }, { ...STEPS[2].captions[1], at: 302.2 }] };
    expect((was.captions[1].at - was.captions[0].at) / was.speed).toBeLessThan(readingSeconds(was.captions[0].text));
    // A hold is the only caption shorter than its reading, and the run stops on it: step 2's handover, step 5's order.
    for (const [n, i] of [[1, 1], [4, 1]]) {
      const held = STEPS[n].captions[i];
      expect([held.hold, (STEPS[n].captions[i + 1].at - held.at) / STEPS[n].speed < readingSeconds(held.text)], `step ${n + 1}`).toEqual([true, true]);
    }
    // And one step ends on a hold, step 2: its last caption stops the run, so the step plays no further than that tick.
    expect(STEPS.map((s) => s.captions.map((c) => c.hold === true))).toEqual([[false, false, false, false], [false, true, false, true], [false, false, false, false], [false, false, false, false, false], [false, true, false, false, false, false]]);
    // Step 5's Truth caption has the time between the climb and the station hearing of it, by the search's record, and
    // is read inside it.
    const [truth, s5] = [STEPS[4].captions[2], scenes().steps[4]];
    expect(Math.round((STEPS[4].captions[3].at - truth.at) * 10)).toBe(s5.heard_tick - s5.climb_tick);
    expect([truth.text.trim().split(/\s+/).length, readingSeconds(truth.text) <= (s5.heard_tick - s5.climb_tick) / 10]).toEqual([20, true]);
  });

  test('a caption that names a moment starts on it: the station’s first lines after the switch-on, the 15 silent after 5 s, heard again after the heal, the order, the climb and the station hearing the climber', () => {
    const [, , jammed, cut, stranded] = STEPS;
    // The source: on at T+05:00, 1,500 m east of the ground station; the station's first report of it within 2.2 s.
    const world = scenarioOf(jammed);
    const [site, on] = [world.jammers![0].site, world.jammers![0].on[0]];
    expect([site.e - world.ground_station.e, site.n - world.ground_station.n]).toEqual([1500, 0]);
    expect(jammed.captions[0].text).toContain(`At ${clock(on[0])} a source of interference switches on east of the ground station`);
    const raised = (perf('m2b/check-interference.json').seeds as { evidence: { first_active_tick: number; first_raised_tick: number } }[]).map((s) => s.evidence.first_raised_tick - s.evidence.first_active_tick);
    expect([raised.length, Math.max(...raised)]).toEqual([20, 22]);
    expect([jammed.start < on[0], jammed.captions[1].at, jammed.captions[jammed.captions.length - 1].at < on[1]]).toEqual([true, on[0] + Math.max(...raised) / 10, true]);
    // The cut: 15 drones from T+05:00 to T+07:00. Its caption comes when the last of them is silent, 4.9 s on, and the
    // heal's when the last is heard again, 0.9 s after it, never before: ten seconds early it would name a count not yet shown.
    const c = scenarioOf(cut).link_cuts![0];
    const contact = perf('m2a/check-contact.json') as { contact_s: number; seeds: { seed: number; silent_after_s: number; heard_again_s: number }[] };
    const [silent, heard] = [Math.max(...contact.seeds.map((s) => s.silent_after_s)), Math.max(...contact.seeds.map((s) => s.heard_again_s))];
    expect([c.nodes.length, c.from_s, c.to_s, contact.contact_s, contact.seeds.length, silent, heard]).toEqual([15, 300, 420, 5, 20, 4.9, 0.9]);
    expect(contact.seeds.find((s) => s.seed === cut.seed)).toMatchObject({ silent_after_s: silent, heard_again_s: heard });
    expect(cut.captions.map((x) => x.at)).toEqual([cut.start, c.from_s + silent, 348, 386, c.to_s + heard]);
    expect([cut.start < c.from_s, cut.captions[1].text.startsWith('Mesh 35/50'), cut.captions[3].at < c.to_s, cut.captions[4].text.startsWith('Heard again')]).toEqual([true, true, true, true]);
    // Stranded, seed 1, by the reconnect gate's own record (docs/perf/m2c/check-reconnect.json), read and not pinned: the
    // team out, the order made inside the outage, one drone climbed after it, the station hearing that drone and then the
    // last of the six. What the record cannot move holds here: the step opens before the outage, its order is the
    // record's and its caption is on the order's tick, the Truth caption selects the drone that climbs, and the 8×
    // caption comes once all six are heard. Whether the captions start on the record's later moments is the next test's.
    const { gate, run, back } = strandedRecord(stranded.seed);
    expect([gate.scenario.startsWith('Stranded'), gate.passed, scenarioOf(stranded).custody?.helpers]).toEqual([true, true, 'climb']);
    expect([run.climbs.length, run.episode_start_s < run.order_s, run.order_s < run.climbs[0].climbed_s, run.climbs[0].climbed_s < back, run.reconnect_s <= run.all_heard_s]).toEqual([1, true, true, true, true]);
    expect([stranded.start < run.episode_start_s, stranded.captions[1].at, stranded.inputs![0].tick, stranded.captions[2].select, stranded.captions[4].at > run.episode_start_s + run.all_heard_s]).toEqual([
      true,
      run.order_s,
      run.order_s * 10,
      { kind: 'drone', id: run.climbs[0].drone },
      true,
    ]);
  });

  // The record was made again on the code that reads a teammate's claim by position (v0.3.2), and the climb and the
  // station's hearing of it moved in it: from 29.0 s and 37.8 s to 32.7 s and 43.8 s. The step follows the record.
  test('step 5’s Truth caption is on the climb’s tick and its picture caption on the tick the station hears the climber, by the reconnect gate’s record', () => {
    const stranded = STEPS[4];
    const { run, back } = strandedRecord(stranded.seed);
    expect(stranded.captions.slice(2, 4).map((x) => x.at)).toEqual([run.climbs[0].climbed_s, back]);
  });

  test('every step’s scene is the one its premise finds (tools/tour/scenes.mjs, docs/perf/tour/scenes.json): a caption that names a moment is on the tick the search found, one that says something lasts is read inside the stretch it lasts, and the drones, the track and the figures it names are the record’s', () => {
    const [glance, handoff, jammed, cut, stranded] = STEPS;
    const [s1, s2, s3, s4, s5] = scenes().steps;
    /** Caption `i`'s last tick: the tick before the next caption's. */
    const lastTick = (step: Step, i: number) => tickOf(step.captions[i + 1]) - 1;
    const drone = (id: number) => ({ kind: 'drone', id });

    // Step 1. The count one short from before the step opens to the tick the last vehicle's track is confirmed, where the
    // caption that says so starts; and whole from there to the end of the step, the last caption read at the step's speed:
    // no count the captions do not teach is on screen while the step is read.
    expect(s1.vehicles).toBe(scenarioOf(glance).vehicles.count);
    expect([glance.start * 10 >= s1.short_from_tick, tickOf(glance.captions[2]), lastTick(glance, 2) <= s1.whole_through_tick]).toEqual([true, s1.found_tick, true]);
    const read = tickOf(glance.captions[3]) + Math.ceil(readingSeconds(glance.captions[3].text) * glance.speed * 10);
    expect([glance.captions.length, glance.captions.every((x) => x.speed === undefined), read <= s1.whole_through_tick]).toEqual([4, true, true]);
    expect([glance.captions[1].text.includes(`${s1.vehicles - 1}/${s1.vehicles} held`), glance.captions[2].text.startsWith(`${s1.vehicles}/${s1.vehicles} held: a drone has just found the twelfth vehicle`)]).toEqual([true, true]);

    // Step 2. The step opens with the old custodian alone on the row and the count standing, and its first caption ends
    // on the tick before that drone is outbid; the hold is on that tick and the next caption on the tick it has handed
    // over. The handed-over caption is read while the old custodian's record still says so and the count still stands,
    // and the newcomer's while its record still says it won the slot from the other.
    const [a, b, t] = [`D${s2.from_drone}`, `D${s2.to_drone}`, trackName(s2.track_number)];
    expect([handoff.select, handoff.captions[3].select]).toEqual([drone(s2.from_drone), drone(s2.to_drone)]);
    expect([handoff.start * 10 >= s2.count.from_tick, handoff.start * 10 > s2.held_since_tick, handoff.start * 10 < s2.row_both_from_tick, s2.won_tick < s2.outbid_tick]).toEqual([true, true, true, true]);
    // The row is read from the step's first tick to the handed-over caption's last: inside the stretch the search read it over.
    const asked = scenes().premise;
    expect([handoff.start * 10 >= s2.outbid_tick - asked.count_before_s * 10, lastTick(handoff, 2) <= s2.handed_over_tick + asked.count_after_s * 10]).toEqual([true, true]);
    expect([tickOf(handoff.captions[1]), tickOf(handoff.captions[2]), handoff.captions[1].hold]).toEqual([s2.outbid_tick, s2.handed_over_tick, true]);
    // The newcomer's caption is the step's last and stops the run on its own tick, where its record still says it won.
    const end = tickOf(handoff.captions[3]);
    expect([handoff.captions.length, handoff.captions[3].hold, lastTick(handoff, 2) + 1 === end]).toEqual([4, true, true]);
    expect([lastTick(handoff, 2) <= s2.says_handed_over_through_tick, lastTick(handoff, 2) <= s2.count.through_tick, end <= s2.says_won_through_tick]).toEqual([true, true, true]);
    // No count the captions do not teach is on screen while the step plays (`tools/tour/scenes.mjs`, "The count on
    // screen"): the count the third caption names stands from before the step's first tick to the tick it ends on, by
    // the search's own record and inside the stretch its premise asked for. The step once played 22.7 s further, to
    // T+05:11, through the tick after the record's last, where the strip reads another count.
    expect([s2.count.from_tick <= handoff.start * 10, end <= s2.count.through_tick, end <= s2.handed_over_tick + asked.count_after_s * 10]).toEqual([true, true, true]);
    expect(handoff.captions.filter((x, i) => i > 0 && !x.hold).map((x) => x.text.includes(`${s2.count.held}/`))).toEqual([true]);
    // Its words: who held what since when, the loss predicted that far ahead, where the newcomer lies, and the count.
    const declared = scenarioOf(handoff).vehicles.count;
    expect(handoff.captions[0].text).toContain(`${a}, ringed, has held vehicle ${t} since ${clockAt(s2.held_since_tick)}`);
    expect(handoff.captions[1].text).toContain(`${a} predicts it will lose sight of ${t} in ${Math.floor(s2.los_loss_s)} s, and ${b}, to its ${s2.at_outbid.to_drone_lies}, has outbid it`);
    expect(handoff.captions[1].text).toContain(`${t}’s row names both for a moment, held · ${[s2.from_drone, s2.to_drone].sort((x, y) => x - y).map((d) => `D${d}`).join(' ')}, then ${b} alone`);
    expect(handoff.captions[2].text).toContain(`${a} is back to searching and the row reads held · ${b}. ${t} was held throughout: the count stayed at ${s2.count.held}/${declared} held`);
    expect(handoff.captions[3].text.startsWith(`${b} is selected. Its card says it took custody of ${t} from ${a}, and how much of the next 20 s it expects to see it. Handovers are rare on purpose: a drone that can follow its vehicle keeps it.`)).toBe(true);
    // The README's row for the step gives the same hold and the same warning, in whole seconds.
    const held = (s2.outbid_tick - s2.held_since_tick) / 10;
    expect(readFileSync(join(ROOT, 'README.md'), 'utf8')).toContain(`A drone that has held a vehicle for ${Math.floor(held)} s predicts it will lose sight of it in ${Math.floor(s2.los_loss_s)} s, and is outbid by one that had no claim on it.`);
    expect(held).toBeGreaterThanOrEqual(20);

    // Step 3. The source on at the scenario's second, after the step opens; the Comms caption comes when the station
    // has its first measured cell in every one of the gate's seeds, this one's among them.
    expect([jammed.start * 10 < s3.on_tick, tickOf(jammed.captions[1]), s3.first_measured_tick <= s3.on_tick + s3.gate_bound_ticks]).toEqual([true, s3.on_tick + s3.gate_bound_ticks, true]);

    // Step 4. Its second caption on the tick the last of the cut's drones is silent, its last on the tick the last is
    // heard again; and the drone that caption says returns is one of them, by its own record the holder of that track
    // since before the cut.
    const c = scenarioOf(cut).link_cuts![0];
    expect([s4.cut_from_tick, s4.cut_to_tick, s4.cut_drones, s4.fleet]).toEqual([c.from_s * 10, c.to_s * 10, c.nodes.length, scenarioOf(cut).fleet.count]);
    expect([tickOf(cut.captions[1]), tickOf(cut.captions[4])]).toEqual([s4.all_silent_tick, s4.all_heard_tick]);
    expect([c.nodes.includes(s4.returning.drone), s4.returning.held_since_tick < s4.cut_from_tick]).toEqual([true, true]);
    expect(cut.captions[4].text).toContain(`${trackName(s4.returning.track_number)}’s row reads held · D${s4.returning.drone}: a returning drone reports a vehicle it held while cut off`);
    expect([cut.captions[1].text.startsWith(`Mesh ${s4.fleet - s4.cut_drones}/${s4.fleet} · 1 group out`), cut.captions[4].text.startsWith(`Heard again: Mesh ${s4.fleet}/${s4.fleet}`)]).toEqual([true, true]);

    // Step 5. The order's caption on the order's tick, with the team already out; the Truth caption on the climb's tick,
    // the climber selected; the picture's on the tick the station hears that drone, and still up when its count of the
    // order is whole; the 8× caption after that; and the last on the first tick from which the count of vehicles stands
    // whole for half a minute. The search's ticks are the reconnect gate's seconds, where the gate records them.
    const { run, back } = strandedRecord(stranded.seed);
    expect([s5.out_tick / 10, s5.order_tick / 10, s5.climb_tick / 10, s5.heard_tick / 10, s5.climb_drone, s5.heard_drone]).toEqual([run.episode_start_s, run.order_s, run.climbs[0].climbed_s, back, run.climbs[0].drone, run.climbs[0].drone]);
    expect(s5.all_heard_tick).toBe(Math.round((run.episode_start_s + run.all_heard_s) * 10));
    expect([s5.fleet, s5.vehicles, s5.inputs]).toEqual([scenarioOf(stranded).fleet.count, scenarioOf(stranded).vehicles.count, 'scenarios/inputs/stranded-order.json']);
    expect(stranded.captions.map(tickOf).slice(1)).toEqual([s5.order_tick, s5.climb_tick, s5.heard_tick, tickOf(stranded.captions[4]), s5.held_all_tick]);
    expect([stranded.start * 10 < s5.out_tick, s5.out_tick < s5.order_tick, lastTick(stranded, 3) >= s5.order_whole_tick, tickOf(stranded.captions[4]) > s5.order_whole_tick, tickOf(stranded.captions[4]) < s5.held_all_tick]).toEqual([true, true, true, true, true]);
    expect([stranded.captions[2].select, stranded.captions[5].select]).toEqual([drone(s5.climb_drone), drone(s5.climb_drone)]);
    expect(stranded.captions[5].text.startsWith(`${s5.vehicles}/${s5.vehicles} held: every vehicle watched`)).toBe(true);
  });

  test('every figure a caption gives is the run’s own, read off the app by the browser test, or comes from the file named here: no numeral is left over', () => {
    const [watch, , jammed, cut, stranded] = STEPS.map(scenarioOf);
    const keep = perf('m2a/keep-station.json') as { before: { valley_watch_20_seeds: { transfers: number } }; after: { valley_watch_20_seeds: { transfers: number } } };
    const contact = perf('m2a/check-contact.json') as { contact_s: number; seeds: { heard_again_s: number }[] };
    const raised = (perf('m2b/check-interference.json').seeds as { evidence: { first_active_tick: number; first_raised_tick: number } }[]).map((s) => s.evidence.first_raised_tick - s.evidence.first_active_tick);
    const north = Math.round(Math.hypot(stranded.fleet.launch_center.e - stranded.ground_station.e, stranded.fleet.launch_center.n - stranded.ground_station.n) / 1000);
    const c = cut.link_cuts![0];
    // The arm with no climb (docs/perf/m2c/check-reconnect-none.json): no seed's team is heard again.
    const none = perf('m2c/check-reconnect-none.json') as { scenario: string; arm: string; no_episode: number; censored: number; seeds: unknown[] };
    expect([none.scenario.startsWith('Stranded'), none.arm, none.no_episode, none.censored, none.seeds.length]).toEqual([true, 'helpers none', 0, 100, 100]);
    /** By step and caption: the words whose figure a committed file gives, each built here from that file. */
    const sourced: Record<number, Record<number, string[]>> = {
      // scenarios/valley-watch.json: twelve vehicles.
      0: { 1: [`out of the ${watch.vehicles.count} in this scenario`] },
      // docs/perf/m2a/keep-station.json: Valley Watch's 20 seeds, before the rule and after.
      1: { 3: ['In 20 runs of this scene', `from ${count(keep.before.valley_watch_20_seeds.transfers)} to ${count(keep.after.valley_watch_20_seeds.transfers)}`] },
      // scenarios/valley-watch-contested.json and docs/perf/m2b/check-interference.json.
      2: { 0: [`At ${clock(jammed.jammers![0].on[0][0])}`], 2: [`within ${Math.max(...raised) / 10} s of switch-on in ${raised.length} test runs`] },
      // scenarios/cut-off.json and docs/perf/m2a/check-contact.json.
      3: {
        0: [`At ${clock(c.from_s)}`, `cuts ${c.nodes.length} of them off`],
        1: [`After ${contact.contact_s} s of silence`],
        3: [`heals at ${clock(c.to_s)}`],
        4: [`In ${contact.seeds.length} test runs`, `within ${Math.max(...contact.seeds.map((s) => s.heard_again_s))} s of the heal`],
      },
      // scenarios/stranded.json (the launch site from the ground station, to the kilometre) and the no-climb arm.
      4: {
        0: [`about ${north} km north of the ground station`],
        5: [`With no climb the team is never heard again, in ${none.censored} of ${none.seeds.length} runs`],
      },
    };
    expect(keep.before.valley_watch_20_seeds.transfers).toBeGreaterThan(keep.after.valley_watch_20_seeds.transfers);
    expect(stranded.fleet.launch_center.n).toBeGreaterThan(stranded.ground_station.n);
    STEPS.forEach((step, n) => {
      const figures = RUN_FIGURES[n];
      // A drone or a track a caption names is one the run's figures or the step's own selections name.
      const named = new Set([...figures.flatMap((f) => `${f.says} ${f.shows} ${f.read.at === 'row' ? f.read.track : ''}`.match(/\b[DT]\d+\b/g) ?? []), ...[step.select, ...step.captions.map((x) => x.select)].flatMap((sel) => (sel?.kind === 'drone' ? [`D${sel.id}`] : []))]);
      step.captions.forEach((caption, i) => {
        let left = caption.text;
        for (const words of [...figures.filter((f) => f.caption === i).map((f) => f.says), ...(sourced[n]?.[i] ?? [])]) {
          expect(caption.text, `${step.title}, caption ${i}`).toContain(words);
          left = left.split(words).join(' ');
        }
        left = left.replace(/\b[DT]\d+\b/g, (id) => (named.has(id) ? '' : id));
        expect(left.match(/\S*\d\S*/g) ?? [], `${step.title}, caption ${i}: ${caption.text}`).toEqual([]);
      });
      // Every figure belongs to a caption of its step, and is read at a tick inside that caption's time.
      for (const f of figures) {
        expect(f.caption < step.captions.length, f.says).toBe(true);
        for (const tick of figureTicks(step.captions, f, 10)) expect(captionIndex(step, tick, 10), `${f.says} at ${tick}`).toBe(f.caption);
      }
    });
    // The numbers written as words.
    expect([STEPS[0].captions[0].text.startsWith('Fifty drones (blue) search five areas'), watch.fleet.count, watch.areas.length]).toEqual([true, 50, 5]);
    expect([STEPS[0].captions[2].text.includes('the twelfth vehicle'), watch.vehicles.count]).toEqual([true, 12]);
    expect([STEPS[3].captions[0].text.startsWith('Fifty drones'), cut.fleet.count, STEPS[3].captions[0].text.includes('for two minutes'), (c.to_s - c.from_s) / 60]).toEqual([true, 50, true, 2]);
    expect([STEPS[4].captions[0].text.startsWith('Six drones'), STEPS[4].captions[3].text.includes('The other five return'), stranded.fleet.count]).toEqual([true, true, 6]);
    // What the last caption says the relay's card says is the card's own summary (`climbSummary`), and the map's word the
    // label's. The three vehicles its count names are the scenario's.
    const cards = readFileSync(join(ROOT, 'web/src/ui/stationCard.ts'), 'utf8');
    const says = RUN_FIGURES[4].find((f) => f.read.at === 'summary')!;
    expect([cards.includes(says.shows), STEPS[4].captions[5].text.includes(says.says), readFileSync(join(ROOT, 'web/src/ui/labels.ts'), 'utf8').includes("RELAY_WORD = 'RELAY'")]).toEqual([true, true, true]);
    expect([STEPS[4].captions[5].text.startsWith(`${stranded.vehicles.count}/${stranded.vehicles.count} held: every vehicle watched`), stranded.vehicles.count]).toEqual([true, 3]);
    // The measured region's name in the caption is the Layers panel's and the map label's.
    const region = RUN_FIGURES[2].find((f) => f.read.at === 'region')!;
    expect([readFileSync(join(ROOT, 'web/src/ui/layers.ts'), 'utf8').includes(`label: '${region.shows}'`), readFileSync(join(ROOT, 'web/src/ui/LabelLayer.tsx'), 'utf8').includes(`line1: '${region.shows}'`), region.says.endsWith(region.shows)]).toEqual([true, true, true]);
    // A drone the cut-off step says returns is one of the 15 the script cuts off.
    const returning = RUN_FIGURES[3].find((f) => f.says.startsWith('a returning drone'))!;
    expect(c.nodes).toContain(Number(/D(\d+)$/.exec(returning.shows)![1]));
  });

  test('step 3’s Comms caption is true of every line that layer draws with nothing selected: an arrowhead’s one-way link, a thick bridge, or a weak link shown dotted', () => {
    const styles = LINK_STYLES.map((r) => r.style);
    // Drawn whatever is selected: the three bridge styles and the two one-way ones. Each carries an arrowhead or is a bridge.
    const always = styles.filter((s) => s.draw !== 'none' && !s.selectedOnly);
    expect(always.map((s) => `${s.kind}${s.bridge ? ' bridge' : ''}`)).toEqual(['twoWay bridge', 'oneWayAB bridge', 'oneWayBA bridge', 'oneWayAB', 'oneWayBA']);
    expect(always.every((s) => s.chevron !== 0 || s.bridge === true)).toBe(true);
    // The rest show only for a selected drone, which this step has none of, but for a weak one an end hangs by: dotted.
    expect(styles.filter((s) => s.selectedOnly).map((s) => `${s.kind} ${s.weakShows}`)).toEqual(['cut false', 'twoWay true']);
    expect([STEPS[2].select, ...STEPS[2].captions.map((c) => c.select)].every((sel) => sel === null || sel === undefined)).toBe(true);
    const caption = STEPS[2].captions[1].text;
    for (const words of ['The Comms layer’s lines are radio links that need attention', 'dotted where one is weak', 'an arrowhead where it works one way only', 'thick where part of the network hangs by that one link']) expect(caption, words).toContain(words);
    // The layer is on for that caption and off for the next, which says so.
    expect([viewAt(STEPS[2], 1).comms, viewAt(STEPS[2], 2).comms, STEPS[2].captions[2].text.startsWith('Links hidden')]).toEqual([true, false, true]);
  });

  test('a figure is read at its caption’s first tick and its last, or at the one end the caption names', () => {
    const captions = [{ at: 10 }, { at: 12.5 }, { at: 12.6 }, { at: 30 }];
    const figure = { says: '', read: { at: 'custody' as const }, shows: '' };
    expect(figureTicks(captions, { ...figure, caption: 0 }, 10)).toEqual([100, 124]);
    expect(figureTicks(captions, { ...figure, caption: 0, when: 'first' }, 10)).toEqual([100]);
    expect(figureTicks(captions, { ...figure, caption: 0, when: 'last' }, 10)).toEqual([124]);
    // A caption one tick long, and the last, which has no end: its first tick alone.
    expect(figureTicks(captions, { ...figure, caption: 1 }, 10)).toEqual([125]);
    expect(figureTicks(captions, { ...figure, caption: 3 }, 10)).toEqual([300]);
  });

  test('the tour’s length is computed from the steps: each one’s load, its playback at its speed, the reading of its last caption and of a caption it holds on; the welcome, the README and the design note say that many minutes', () => {
    expect(scriptedSeconds([{ ...STEPS[0], start: 100, speed: 4, captions: [{ at: 100, text: '' }, { at: 140, text: '' }] }])).toBe(10);
    // A caption that plays faster: 20 simulated seconds at 2×, then 40 at 8× from the caption that says so.
    expect(scriptedSeconds([{ ...STEPS[0], start: 100, speed: 2, captions: [{ at: 100, text: '' }, { at: 120, text: '', speed: 8 }, { at: 160, text: '', speed: 1 }] }])).toBe(10 + 5);
    // One step by hand: 8 s to load, 40 simulated seconds at 4×, a held caption of six words and a last one of three.
    const one: Step = { ...STEPS[0], start: 100, speed: 4, captions: [{ at: 100, text: 'a b c' }, { at: 120, text: 'one two three four five six', hold: true }, { at: 140, text: 'x y z' }] };
    expect(tourSeconds([one], 8)).toBe(8 + 10 + 4 + 3);
    expect(tourSeconds([one, one], 0)).toBe(2 * 17);
    const playback = scriptedSeconds();
    const reading = STEPS.reduce((sum, s) => sum + readingSeconds(s.captions[s.captions.length - 1].text), 0) + readingSeconds(STEPS[1].captions[1].text) + readingSeconds(STEPS[4].captions[1].text);
    expect(tourSeconds()).toBeCloseTo(STEPS.length * LOAD_SECONDS + playback + reading, 6);
    expect(TOUR_MINUTES).toBe(Math.round(tourSeconds() / 60));
    // As it stands: the playback, the reading on top of it and the five loads, in whole seconds, and the minutes said.
    expect([Math.round(playback), Math.round(reading), STEPS.length * LOAD_SECONDS, TOUR_MINUTES]).toEqual([184, 106, 10, 5]);
    // Five minutes: the sum is 300 s, under the five and a half where the minutes said would turn to six, and over the
    // four and a half where they would turn to four. Each step opens from a checkpoint, so its load is 2 s and not 7.
    expect([tourSeconds() < 330, tourSeconds() >= 270]).toEqual([true, true]);
    // Wherever the length is written, it is this one.
    const word = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'][TOUR_MINUTES];
    expect(readFileSync(join(ROOT, 'README.md'), 'utf8')).toContain(`[Take the ${word}-minute tour]`);
    expect(readFileSync(join(ROOT, 'docs/specs/2026-11-20-guide-and-tour.md'), 'utf8')).toContain(`**Take the tour (${TOUR_MINUTES} min)**`);
    expect(readFileSync(join(ROOT, 'web/src/guide/Guide.tsx'), 'utf8')).toContain('Take the tour ({TOUR_MINUTES} min)');
  });

  test('the words: plain characters Plex Sans draws, no caption over the card’s length, and nothing outside sensing, tracking, comms, coordination and supervision, in the captions or anywhere in the guide’s source', () => {
    const outside = /weapon|target|strike|engage|attack|enemy|hostile|kill|destroy|lethal|munition|effector/i;
    for (const step of STEPS) {
      for (const c of step.captions) {
        expect(outsideFace(c.text, 'sans'), c.text).toEqual([]);
        expect(c.text.length, c.text).toBeLessThanOrEqual(260);
        expect(c.text, c.text).not.toMatch(outside);
      }
    }
    // The welcome's, the closing card's and About's words, with the comments beside them: every file here but the tests,
    // which name the words they refuse. A link's `target` attribute and a key event's `currentTarget` are the DOM's names.
    const dir = fileURLToPath(new URL('.', import.meta.url));
    const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.test.ts'));
    expect(files).toEqual(expect.arrayContaining(['About.tsx', 'Guide.tsx', 'aboutText.ts', 'figures.ts', 'steps.ts']));
    const words = (f: string) => readFileSync(join(dir, f), 'utf8').replace(/currentTarget|target="_blank"/g, '');
    expect(files.filter((f) => outside.test(words(f)))).toEqual([]);
    expect(outside.test('a target')).toBe(true);
    // No caption says a drone takes, outbids or hands over but step 2's, whose browser test reads it off both drones' cards.
    const transfer = /\b(takes?|took|outbids?|outbid|hands? over|handed over|handing over)\b/i;
    expect(STEPS.map((s) => s.captions.some((c) => transfer.test(c.text)))).toEqual([false, true, false, false, false]);
  });
});

describe('the caption shown and the view it sets', () => {
  const step: Step = {
    title: 'A step',
    scenario: '/valley-watch.json',
    seed: 1,
    start: 100,
    lens: 'picture',
    comms: true,
    select: null,
    speed: 2,
    captions: [
      { at: 100, text: 'first' },
      { at: 110.5, text: 'second', comms: false, hold: true },
      { at: 120, text: 'third', lens: 'truth', select: { kind: 'drone', id: 3 } },
      { at: 130, text: 'fourth', lens: 'picture' },
    ],
  };

  test('the caption is the last whose second has come, to the tick; the first before any has, as a seek settles from tick 0', () => {
    expect([0, 999, 1000, 1104, 1105, 1199, 1200, 1300, 99_999].map((tick) => captionIndex(step, tick, 10))).toEqual([0, 0, 0, 0, 1, 1, 2, 3, 3]);
    // The session's own tick rate, not an assumed one.
    expect(captionIndex(step, 2210, 20)).toBe(1);
  });

  test('the view at a caption is the step’s own with each change up to it: a change stays until another caption makes one', () => {
    expect(viewAt(step, 0)).toEqual({ lens: 'picture', comms: true, select: null });
    expect(viewAt(step, 1)).toEqual({ lens: 'picture', comms: false, select: null });
    expect(viewAt(step, 2)).toEqual({ lens: 'truth', comms: false, select: { kind: 'drone', id: 3 } });
    expect(viewAt(step, 3)).toEqual({ lens: 'picture', comms: false, select: { kind: 'drone', id: 3 } });
    // The same selection object at each caption that keeps it, so a caption that changes nothing selects nothing again.
    expect(viewAt(step, 3).select).toBe(viewAt(step, 2).select);
  });

  test('the card sets the whole view at its first showing, then only what a new caption changes: shown again at the same caption it sets nothing, so a lens or a selection the visitor set stays (review finding 7)', () => {
    expect(viewChanges(step, null, 0)).toEqual({ lens: 'picture', comms: true, select: null });
    expect(viewChanges(step, null, 2)).toEqual(viewAt(step, 2));
    // Collapsed and shown at the same caption: nothing, whatever the visitor chose meanwhile.
    for (const i of [0, 1, 2, 3]) expect(viewChanges(step, i, i), `caption ${i}`).toEqual({});
    // A new caption sets what it changes and leaves the rest alone: the Comms layer at the second, not the lens.
    expect(viewChanges(step, 0, 1)).toEqual({ comms: false });
    expect(viewChanges(step, 1, 2)).toEqual({ lens: 'truth', select: { kind: 'drone', id: 3 } });
    expect(viewChanges(step, 2, 3)).toEqual({ lens: 'picture' });
    // Several captions at once, by a seek: what differs between the two, either way.
    expect(viewChanges(step, 0, 3)).toEqual({ comms: false, select: { kind: 'drone', id: 3 } });
    expect(viewChanges(step, 3, 0)).toEqual({ comms: true, select: null });
    // The last step's last caption asks for the 3 key: showing the card again there leaves the lens the visitor took.
    const last = STEPS[4].captions.length - 1;
    expect(viewChanges(STEPS[4], last, last)).toEqual({});
  });

  test('a hold stops the run on the caption’s own tick every time playback reaches it, and at no other time: not at the card’s first showing, not paused, not on the way back, not past it (review finding 5)', () => {
    // Played into: the hold's tick, at the session's tick rate.
    expect(holdTick(step, 0, 1, true, 10)).toBe(1105);
    expect(holdTick(step, 0, 1, true, 20)).toBe(2210);
    // Every time, with no memory of the last: a visitor who seeks back and plays on is stopped there again.
    expect([holdTick(step, 0, 1, true, 10), holdTick(step, 0, 1, true, 10)]).toEqual([1105, 1105]);
    // A slow frame that skipped the hold's caption still stops on it.
    expect(holdTick(step, 0, 2, true, 10)).toBe(1105);
    // The card's first showing, a paused scrub or a seek (`playing` false), the way back, and playing on from the hold.
    expect([holdTick(step, null, 1, true, 10), holdTick(step, 0, 1, false, 10), holdTick(step, 2, 1, true, 10), holdTick(step, 1, 1, true, 10), holdTick(step, 1, 2, true, 10), holdTick(step, 2, 3, true, 10)]).toEqual([null, null, null, null, null, null]);
  });

  test('the shipped steps: Jammed opens with the Comms layer on, hides it and then shows Truth; Cut off shows Truth and returns; step 2 selects the drone that hands over and then the one that takes over, and holds at the handover; the last step holds at its order, shows the climb in Truth with D3 selected, returns to the picture with nothing selected, and selects D3 again for its card', () => {
    const views = (s: Step) => s.captions.map((_, i) => viewAt(s, i));
    expect(views(STEPS[2]).map((v) => `${v.lens} ${v.comms}`)).toEqual(['picture true', 'picture true', 'picture false', 'truth false']);
    expect(views(STEPS[3]).map((v) => v.lens)).toEqual(['picture', 'picture', 'truth', 'picture', 'picture']);
    expect(views(STEPS[4]).map((v) => [v.lens, v.select?.kind === 'drone' ? v.select.id : null])).toEqual([['picture', null], ['picture', null], ['truth', 3], ['picture', null], ['picture', null], ['picture', 3]]);
    // The picture's caption closes the card the Truth caption opened, and the last opens it again.
    expect([viewChanges(STEPS[4], 2, 3), viewChanges(STEPS[4], 3, 4), viewChanges(STEPS[4], 4, 5)]).toEqual([{ lens: 'picture', select: null }, {}, { select: { kind: 'drone', id: 3 } }]);
    // The handover the search found (docs/perf/tour/scenes.json; Valley Watch seed 5, D19 to D35): the old custodian
    // selected until the caption that selects the newcomer, and the run held on the tick the old one is outbid.
    const found = scenes().steps[1];
    const [from, to] = [found.from_drone, found.to_drone];
    expect(views(STEPS[1]).map((v) => (v.select?.kind === 'drone' ? v.select.id : null))).toEqual([from, from, from, to]);
    expect(STEPS.map((s) => s.captions.map((c) => c.hold === true).indexOf(true))).toEqual([-1, 1, -1, -1, 1]);
    // The step's last caption selects the newcomer and holds: playback that reaches it stops on its own tick.
    expect([STEPS[1].captions[3].hold, holdTick(STEPS[1], 2, 3, true, 10)]).toEqual([true, Math.round(STEPS[1].captions[3].at * 10)]);
    expect(holdTick(STEPS[4], 0, 1, true, 10)).toBe(scenes().steps[4].order_tick);
    expect([Math.round(STEPS[1].captions[1].at * 10), Math.round(STEPS[1].captions[2].at * 10)]).toEqual([found.outbid_tick, found.handed_over_tick]);
    expect(holdTick(STEPS[1], 0, 1, true, 10)).toBe(found.outbid_tick);
  });
});
